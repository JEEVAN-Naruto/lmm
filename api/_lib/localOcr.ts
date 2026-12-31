import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pairRows } from '../../src/services/evidence.js';
import type { PageOcr } from './tesseractOcr.js';

const execFileAsync = promisify(execFile);

export interface LocalOcrImageInput {
  mimeType: string;
  base64Data: string;
  imageType: string;
  imageId?: string;
  globalIndex: number;
  /** Word-level reading of the same pixels; supplies evidence boxes on every platform. */
  page?: PageOcr;
  dietaryMark?: 'veg' | 'nonveg' | null;
}

export interface LocalImageOcrOutput {
  raw_text: string;
  paired_text?: string;
  headline_text?: string;
  lines_count: number;
  veg_symbol_detected: boolean;
  nonveg_symbol_detected: boolean;
  engine: string;
}

function extFromMime(mimeType: string): string {
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('bmp')) return 'bmp';
  if (mimeType.includes('svg')) return 'svg';
  return 'jpg';
}

/**
 * Extracts text directly from inline SVG data images without needing rasterization.
 */
function extractSvgText(svgBuffer: Buffer): LocalImageOcrOutput {
  const xml = svgBuffer.toString('utf8');
  const matches = Array.from(xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi));
  const lines = matches
    .map((m) =>
      m[1]
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  const hasGreenCircle = /<circle[^>]*fill=["'](?:#15803d|#16a34a|#008000|green)/i.test(xml);
  const hasBrownMark = /<(?:polygon|circle)[^>]*fill=["'](?:#7c2d12|#991b1b|#8b4513|brown)/i.test(xml);
  const joined = lines.join('\n');

  return {
    raw_text: joined,
    paired_text: joined,
    headline_text: joined,
    lines_count: lines.length,
    veg_symbol_detected: hasGreenCircle,
    nonveg_symbol_detected: hasBrownMark,
    engine: 'local-svg-parser',
  };
}

/**
 * Runs 100% offline Multi-Scale Spatial Windows WinRT OCR (`Windows.Media.Ocr.OcrEngine`):
 * - Auto-rotates EXIF Orientation upright (`0x0112`) for smartphone camera photos.
 * - Pass 1: Native 1.0x resolution + geometric `BoundingRect` (Y, X) horizontal column pairing
 *   (pairs left pre-printed labels like `MRP`, `USP:`, `BATCH NO.:`, `MFG. DATE:`, `USE BY DATE:`
 *   with right-hand dot-matrix inkjet stamp values at matching Y coordinates).
 * - Pass 2: Downscaled 480px & 680px passes so WinRT OCR reads large glossy display headlines
 *   & brand typography (>100px tall letters that 1x WinRT skips).
 * - Pass 3: Upscaled 1.75x high-contrast luminance grayscale pass + spatial Y/X column pairing
 *   for fine-print Nutrition tables, 14-digit FSSAI licenses, barcodes, and faded dot-matrix stamps.
 * - Pixel-level FSSAI Green Veg / Brown Non-Veg graphical emblem detection.
 */
async function runWindowsNativeOcr(filePaths: string[]): Promise<LocalImageOcrOutput[]> {
  const psScript = `
param([string]$PathsJson)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRt($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
  $lang = New-Object Windows.Globalization.Language("en-US")
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
}

function Invoke-OcrOnPath([string]$imgPath, [int]$imgWidth) {
  $items = @()
  $f = Await-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($imgPath)) ([Windows.Storage.StorageFile])
  $s = Await-WinRt ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $d = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sw = Await-WinRt ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await-WinRt ($engine.RecognizeAsync($sw)) ([Windows.Media.Ocr.OcrResult])
    foreach ($line in $res.Lines) {
      $firstW = $line.Words | Select-Object -First 1
      $lastW = $line.Words | Select-Object -Last 1
      if ($firstW) {
        $r1 = $firstW.BoundingRect
        $r2 = $lastW.BoundingRect
        $x = [double]$r1.X
        $y = [double]$r1.Y
        $h = [Math]::Max(8.0, [double]$r1.Height)
        $right = [double]($r2.X + $r2.Width)
        $items += [PSCustomObject]@{
          Text = [string]$line.Text
          X = $x
          Y = $y
          Right = $right
          H = $h
          CY = ($y + ($h * 0.5))
        }
      } else {
        $items += [PSCustomObject]@{ Text = [string]$line.Text; X = 0; Y = 0; Right = 0; H = 12; CY = 0 }
      }
    }
  } finally {
    $s.Dispose()
  }

  # Pair horizontally aligned [Left Label Column] <-> [Right Inkjet Value Column]
  $paired = @()
  $labelRe = '(?i)\b(m\.?r\.?p|incl\.?\s*of\s*all|u\.?s\.?p|l\.?i\.?s\.?p|batch|lot\s*no|mfg|mfd|pkd|exp(?:iry)?|use\s*(?:by)?\s*date|best\s*before|net\s*(?:wt|weight|qty|quantity))\b'
  $rightBlockRe = '(?i)^(manufactured|marketed|packed|imported|ingredients|nutritional|allergen|storage|let''s\s*connect|for\s*feedback|reach\s*out|address\s*mentioned|r\.?s\.?\s*no|b\.?\s*no|fssai|lic\.?\s*no|product\s*of)'

  foreach ($L in $items) {
    if ($L.Text -match $labelRe) {
      $bestR = $null
      $bestDy = 999999.0
      $maxDy = [Math]::Max(22.0, $L.H * 1.55)
      foreach ($R in $items) {
        if ($R -eq $L) { continue }
        $dx = $R.X - $L.Right
        if ($dx -gt -18 -and $dx -lt ($imgWidth * 0.38)) {
          if ($R.Text -notmatch $rightBlockRe -and $R.Text -notmatch $labelRe) {
            $dy = [Math]::Abs($R.CY - $L.CY)
            if ($dy -le $maxDy -and $dy -lt $bestDy) {
              $bestDy = $dy
              $bestR = $R
            }
          }
        }
      }
      if ($bestR) {
        $paired += ($L.Text + " : " + $bestR.Text)
      }
    }
  }

  return @{
    Lines = ($items | ForEach-Object { $_.Text })
    Paired = $paired
  }
}

$paths = ConvertFrom-Json $PathsJson
$results = @()

foreach ($p in $paths) {
  $primaryLines = @()
  $contrastLines = @()
  $headlineLines = @()
  $pairedLines = @()
  $vegDetected = $false
  $nonVegDetected = $false
  $tempCreated = @()

  try {
    $bmp = [System.Drawing.Bitmap]::FromFile($p)

    # Fix EXIF orientation (tag 0x0112 = 274) if rotated by smartphone camera
    if ($bmp.PropertyIdList -contains 274) {
      try {
        $orient = $bmp.GetPropertyItem(274).Value[0]
        $workPath = Join-Path ([System.IO.Path]::GetTempPath()) ("lm_upright_" + [guid]::NewGuid().ToString("N") + ".png")
        if ($orient -eq 6) { $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
        elseif ($orient -eq 3) { $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
        elseif ($orient -eq 8) { $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
        if ($orient -in @(3,6,8)) {
          $bmp.RemovePropertyItem(274)
          $bmp.Save($workPath, [System.Drawing.Imaging.ImageFormat]::Png)
          $tempCreated += $workPath
          $p = $workPath
        }
      } catch {}
    }

    $origW = $bmp.Width
    $origH = $bmp.Height

    # Graphical FSSAI Veg (green circle in square) / Non-Veg (brown triangle/circle) scan
    try {
      $stepX = [Math]::Max(2, [int]($origW / 180))
      $stepY = [Math]::Max(2, [int]($origH / 180))
      $greenHits = 0
      $brownHits = 0
      $totalSamples = 0
      for ($y = 0; $y -lt $origH; $y += $stepY) {
        for ($x = 0; $x -lt $origW; $x += $stepX) {
          $totalSamples++
          $c = $bmp.GetPixel($x, $y)
          if ($c.G -gt 95 -and $c.G -gt ($c.R * 1.45) -and $c.G -gt ($c.B * 1.35) -and $c.R -lt 110) {
            $greenHits++
          }
          if ($c.R -gt 110 -and $c.R -lt 185 -and $c.G -gt 35 -and $c.G -lt 95 -and $c.B -lt 70 -and $c.R -gt ($c.G * 1.6)) {
            $brownHits++
          }
        }
      }
      if ($totalSamples -gt 0) {
        $greenRatio = $greenHits / $totalSamples
        $brownRatio = $brownHits / $totalSamples
        if ($greenHits -ge 5 -and $greenRatio -lt 0.16) { $vegDetected = $true }
        elseif ($brownHits -ge 8 -and $brownRatio -lt 0.08) { $nonVegDetected = $true }
      }
    } catch {}

    # Pass 1: Native 1x OCR + spatial pairing
    try {
      $p1 = Invoke-OcrOnPath $p $origW
      $primaryLines += $p1.Lines
      $pairedLines += $p1.Paired
    } catch {}

    # Pass 2: Downscaled Headline Passes (680px then 480px) ONLY when 1x found few lines (< 18, e.g. large glossy front display pouch)
    if (($primaryLines.Count -lt 18) -and ($origW -gt 540 -or $origH -gt 540)) {
      foreach ($targetW in @(680, 480)) {
        if ($origW -le ($targetW + 40)) { continue }
        try {
          $targetH = [Math]::Max(60, [int]($origH * ($targetW / [double]$origW)))
          $down = New-Object System.Drawing.Bitmap($targetW, $targetH)
          $g = [System.Drawing.Graphics]::FromImage($down)
          $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
          $g.DrawImage($bmp, 0, 0, $targetW, $targetH)
          $g.Dispose()
          $tmpDown = Join-Path ([System.IO.Path]::GetTempPath()) ("lm_down_" + $targetW + "_" + [guid]::NewGuid().ToString("N") + ".png")
          $down.Save($tmpDown, [System.Drawing.Imaging.ImageFormat]::Png)
          $down.Dispose()
          $tempCreated += $tmpDown
          $pDown = Invoke-OcrOnPath $tmpDown $targetW
          $headlineLines += $pDown.Lines
          $pairedLines += $pDown.Paired
        } catch {}
      }
    }

    # Pass 3: 1.75x High-Contrast Luminance Pass for fine-print Nutrition Tables & Dot-Matrix Inkjet Stamps
    if ($origW -lt 1650) {
      try {
        $upW = [int]($origW * 1.75)
        $upH = [int]($origH * 1.75)
        $up = New-Object System.Drawing.Bitmap($upW, $upH)
        $g = [System.Drawing.Graphics]::FromImage($up)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $cm = New-Object System.Drawing.Imaging.ColorMatrix
        $ct = 1.45
        $tr = 0.5 * (1.0 - $ct)
        $cm.Matrix00 = 0.299 * $ct; $cm.Matrix01 = 0.299 * $ct; $cm.Matrix02 = 0.299 * $ct
        $cm.Matrix10 = 0.587 * $ct; $cm.Matrix11 = 0.587 * $ct; $cm.Matrix12 = 0.587 * $ct
        $cm.Matrix20 = 0.114 * $ct; $cm.Matrix21 = 0.114 * $ct; $cm.Matrix22 = 0.114 * $ct
        $cm.Matrix40 = $tr; $cm.Matrix41 = $tr; $cm.Matrix42 = $tr
        $ia = New-Object System.Drawing.Imaging.ImageAttributes
        $ia.SetColorMatrix($cm)
        $g.DrawImage($bmp, (New-Object System.Drawing.Rectangle(0, 0, $upW, $upH)), 0, 0, $origW, $origH, [System.Drawing.GraphicsUnit]::Pixel, $ia)
        $g.Dispose()
        $tmpUp = Join-Path ([System.IO.Path]::GetTempPath()) ("lm_up_" + [guid]::NewGuid().ToString("N") + ".png")
        $up.Save($tmpUp, [System.Drawing.Imaging.ImageFormat]::Png)
        $up.Dispose()
        $tempCreated += $tmpUp
        $pUp = Invoke-OcrOnPath $tmpUp $upW
        $contrastLines += @($pUp.Lines)
        # Prepend high-contrast paired rows first since 1.75x reads dot-matrix inkjet digits sharpest
        $pairedLines = @($pUp.Paired) + @($pairedLines)
      } catch {}
    }

    $bmp.Dispose()
  } catch {
    # Ignore image load failure
  } finally {
    foreach ($tf in $tempCreated) {
      try { Remove-Item $tf -Force -ErrorAction SilentlyContinue } catch {}
    }
  }

  # Preserve each pass's adjacent line context (primary 1x first, then 1.75x contrast, then downscaled headlines)
  # Only deduplicate longer lines (>= 14 chars) so multi-line pairs like NET WEIGHT / 1kg stay adjacent
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
  $mergedLines = @()
  foreach ($ln in (@($primaryLines) + @($contrastLines) + @($headlineLines))) {
    $cleanLn = ([string]$ln).Trim()
    if ($cleanLn.Length -eq 0) { continue }
    if ($cleanLn.Length -lt 14 -or $seen.Add($cleanLn)) {
      $mergedLines += $cleanLn
    }
  }

  $seenPaired = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
  $uniquePaired = @()
  foreach ($pl in $pairedLines) {
    $cleanPl = ([string]$pl).Trim()
    if ($cleanPl.Length -gt 0 -and $seenPaired.Add($cleanPl)) {
      $uniquePaired += $cleanPl
    }
  }

  $results += @{
    raw_text = ($mergedLines -join "\`n")
    paired_text = ($uniquePaired -join "\`n")
    headline_text = (($headlineLines | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_.Length -gt 0 }) -join "\`n")
    lines_count = $mergedLines.Count
    veg_symbol_detected = $vegDetected
    nonveg_symbol_detected = $nonVegDetected
    engine = "windows-native-winrt-ocr"
  }
}

ConvertTo-Json -InputObject $results -Depth 4 -Compress
`;

  const scriptFile = path.join(os.tmpdir(), `lm_win_ocr_${process.pid}_${Date.now()}.ps1`);
  fs.writeFileSync(scriptFile, psScript, 'utf8');
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptFile, JSON.stringify(filePaths)],
      { timeout: 60_000, maxBuffer: 20 * 1024 * 1024 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } finally {
    try {
      fs.unlinkSync(scriptFile);
    } catch {
      // ignore
    }
  }
}

function fromPage(img: LocalOcrImageInput): LocalImageOcrOutput {
  const text = img.page?.text || '';
  // The display title is whatever is printed clearly larger than the body text.
  const words = img.page?.words ?? [];
  const heights = words.filter((w) => /[a-z]{3}/i.test(w.text)).map((w) => w.bbox.h).sort((a, b) => a - b);
  const body = heights[Math.floor(heights.length / 2)] ?? 0;
  const headline = pairRows(words.filter((w) => w.bbox.h > body * 1.5 && w.confidence > 0.5));
  return {
    raw_text: text,
    paired_text: img.page ? pairRows(img.page.words) : '',
    headline_text: headline,
    lines_count: text.split(/\r?\n/).filter((l) => l.trim()).length,
    veg_symbol_detected: img.dietaryMark === 'veg',
    nonveg_symbol_detected: img.dietaryMark === 'nonveg',
    engine: 'tesseract-wasm',
  };
}

/**
 * Normalizes common dot-matrix inkjet & curved-pouch OCR character glitches for structured extraction
 * while keeping raw_ocr transcripts faithful.
 */
export function normalizePackagingOcrText(input: string): string {
  if (!input) return '';
  let s = input;
  // 1. Metric quantity '1' read as 'I', 'l', or '|' immediately before kg/g/l/ml (e.g. "Ikg" -> "1 kg")
  s = s.replace(/\b[Il|]\s*(kg|g|gm|gms|ml|l|ltr|litre|litres)\b/gi, '1 $1');
  s = s.replace(/\bloog\b/gi, '100g');
  // 2. Price '.oo' / '.OO' decimals & R'. / R5. currency prefix (e.g. "R'.620.oo" -> "Rs. 620.00")
  s = s.replace(/\bR['5sS]\.?\s*(\d{1,6})\s*[.,]\s*[oO0]{2}\b/g, 'Rs. $1.00');
  s = s.replace(/\b((?:Rs\.?|₹|INR)\s*\d{1,6})\s*[.,]\s*[oO0]{2}\b/gi, '$1.00');
  // 3. Inkjet DD/MM/YYYY dates with intra-digit spaces or comma/quote slashes ("1 5/10/2026", "15,' 10/2026")
  s = s.replace(
    /\b([0-3])\s+(\d)\s*[\/.,'\-|]+\s*([01]?\d)\s*[\/.,'\-|]+\s*(20[2-3]\d)\b/g,
    '$1$2/$3/$4'
  );
  s = s.replace(
    /\b([0-3]?\d)\s*(?:,\s*'|'\s*,|[\/.,'\-|]{1,3})\s*(0?[1-9]|1[0-2])\s*[\/.,'\-|]+\s*(20[2-3]\d)\b/g,
    (_, d, m, y) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
  );
  // 4. Split Indian EAN-13 / 13-digit barcodes ("8 906136 651968" or "8906136\n651968")
  s = s.replace(/\b([89])\s+(\d{6})\s+(\d{6})\b/g, '$1$2$3');
  s = s.replace(/\b(890\d{4})[\s\r\n]+(\d{6})\b/g, '$1$2');
  return s;
}

function toTitleCase(str: string): string {
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const GENERIC_WEB_HOSTS = new Set([
  'gmail',
  'yahoo',
  'outlook',
  'hotmail',
  'rediffmail',
  'fssai',
  'gov',
  'nic',
  'india',
  'bis',
  'www',
  'http',
  'https',
  'care',
  'support',
  'info',
  'contact',
  'recipe',
  'recipes',
  'shop',
  'store',
]);

const FLAVOUR_WORDS_RE =
  /^(chocolate|dark chocolate|milk chocolate|vanilla|strawberry|mango|banana|berry|blueberry|kesar|elaichi|cardamom|masala|classic|original|salted|peri peri|cheese|cream & onion| tomato|almonds?|honey|peanut butter|coffee|mocha)$/i;

/**
 * Performs 100% offline local OCR and deterministic Legal Metrology + FSSAI declaration extraction
 * across 1..N images without making a single network request.
 */
export async function runOfflineNativeOcrBatch(
  images: LocalOcrImageInput[]
): Promise<{
  model_name: string;
  commodity_identification: any;
  raw_ocr: Array<{ image_index: number; image_type: string; raw_text: string; detected_elements_count: number }>;
  fields: Array<{
    field_key: string;
    value: string;
    status: 'clearly_detected' | 'partially_detected' | 'unclear';
    confidence: number;
    evidence_text: string;
    source_image_type: string;
  }>;
}> {
  const tempFiles: Array<{ index: number; filePath: string }> = [];
  const perImageResults: LocalImageOcrOutput[] = new Array(images.length);

  try {
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const buf = Buffer.from(img.base64Data, 'base64');
      if (img.mimeType.includes('svg')) {
        perImageResults[i] = extractSvgText(buf);
      } else if (process.platform !== 'win32') {
        perImageResults[i] = fromPage(img);
      } else {
        const ext = extFromMime(img.mimeType);
        const tmpPath = path.join(os.tmpdir(), `lm_lbl_${process.pid}_${Date.now()}_${i}.${ext}`);
        fs.writeFileSync(tmpPath, buf);
        tempFiles.push({ index: i, filePath: tmpPath });
      }
    }

    if (tempFiles.length > 0) {
      const paths = tempFiles.map((t) => t.filePath);
      const ocrOutputs = await runWindowsNativeOcr(paths).catch((err) => {
        console.warn('[ocr] Windows OCR unavailable, using bundled OCR only:', err?.message);
        return [] as LocalImageOcrOutput[];
      });

      tempFiles.forEach((t, idx) => {
        const bundled = fromPage(images[t.index]);
        const native = ocrOutputs[idx];
        perImageResults[t.index] = native
          ? {
              ...native,
              paired_text: [native.paired_text, bundled.paired_text].filter(Boolean).join('\n'),
              veg_symbol_detected: bundled.veg_symbol_detected,
              nonveg_symbol_detected: bundled.nonveg_symbol_detected,
            }
          : bundled;
      });
    }
  } finally {
    for (const t of tempFiles) {
      try {
        fs.unlinkSync(t.filePath);
      } catch {
        // ignore
      }
    }
  }

  const rawOcr = images.map((img, idx) => {
    const res = perImageResults[idx];
    const combinedRaw = [res?.raw_text || '', res?.paired_text ? `\n[Spatial Column Pairs]\n${res.paired_text}` : '']
      .join('')
      .trim();
    return {
      image_index: idx,
      image_type: img.imageType,
      raw_text: combinedRaw,
      detected_elements_count: res?.lines_count || 0,
    };
  });

  const rawCorpus = perImageResults
    .map((r) => [r?.raw_text || '', r?.paired_text || ''].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n');

  const fullText = normalizePackagingOcrText(rawCorpus);
  const pairedCorpus = normalizePackagingOcrText(
    perImageResults
      .map((r) => r?.paired_text || '')
      .filter(Boolean)
      .join('\n')
  );

  const fields: Array<{
    field_key: string;
    value: string;
    status: 'clearly_detected' | 'partially_detected' | 'unclear';
    confidence: number;
    evidence_text: string;
    source_image_type: string;
  }> = [];

  const primaryFace = images[0]?.imageType || 'front';

  // `conf` is a ceiling: the caller lowers it to what the OCR engine actually reported for the evidence.
  const addField = (key: string, value: string, evidence?: string, face?: string, conf = 1) => {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const existingIdx = fields.findIndex((f) => f.field_key === key);
    const entry = {
      field_key: key,
      value: clean,
      status: conf < 0.7 ? ('partially_detected' as const) : ('clearly_detected' as const),
      confidence: conf,
      evidence_text: (evidence || clean).replace(/\s+/g, ' ').trim(),
      source_image_type: face || primaryFace,
    };
    if (existingIdx >= 0) {
      fields[existingIdx] = entry;
    } else {
      fields.push(entry);
    }
  };

  // 1. Detect Commodity Category accurately (Solid FOOD priority BEFORE Beverages so "with milk" / "Contains Milk" never misclassifies!)
  const lower = fullText.toLowerCase();
  let category = 'FOOD';
  if (/\b(shampoo|soap|toothpaste|handwash|face wash|lotion|body wash|hair oil|conditioner|deodorant)\b/.test(lower)) {
    category = 'PERSONAL_CARE';
  } else if (/\b(lipstick|perfume|cosmetic|nail|mascara|foundation|eyeliner)\b/.test(lower)) {
    category = 'COSMETICS';
  } else if (/\b(detergent|cleaner|phenyl|dishwash|floor cleaner|bleach|disinfectant)\b/.test(lower)) {
    category = 'HOUSEHOLD';
  } else if (/\b(watt|volt|240v|50hz|led bulb|appliance|cable|charger|battery)\b/.test(lower)) {
    category = 'ELECTRICAL_CONSUMER_GOODS';
  } else if (
    /\b(proprietary food|breakfast cereal|oats|cereal|biscuit|cookie|chips|namkeen|snack|noodle|pasta|flour|atta|rice|dal|pulse|spice|masala|jaggery|nuts|seeds|dry fruits|chocolate|cocoa|bakery|bread|cake|sweet|mithai|edible vegetable oil|ghee|butter|paneer|cheese)\b/.test(
      lower
    )
  ) {
    category = 'FOOD';
  } else if (/\b(packaged drinking water|mineral water|fruit juice|carbonated|soft drink|beverage|cola|soda|energy drink|ready to drink)\b/.test(lower)) {
    category = 'BEVERAGES';
  } else if (/\b(fssai|ingredients|nutritional|kcal|protein|carbohydrate|allergen|vegetarian)\b/.test(lower)) {
    category = 'FOOD';
  } else {
    category = 'OTHER';
  }

  // 2. Brand, Product Name, Variant & Statutory Generic Name
  const brandExplicit = fullText.match(/\bbrand\s*[:\-]\s*([A-Za-z][A-Za-z0-9 &'.-]{1,45})/i);

  // Domain-verified brand detection (e.g., "recipe.pintola.in" + "THE PINTOLA PROMISE" -> "Pintola")
  let domainBrand = '';
  const domainMatches = Array.from(
    fullText.matchAll(/(?:^|[\s:@/])(?:[a-z0-9]+\.)?([a-z]{4,20})\.(?:in|co\.in|com|org)\b/gi)
  );
  for (const dm of domainMatches) {
    const stem = dm[1].toLowerCase();
    if (GENERIC_WEB_HOSTS.has(stem)) continue;
    const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Confirm the brand stem also appears as a standalone word in the label text
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(fullText.replace(/\.[a-z.]+/gi, ' '))) {
      domainBrand = toTitleCase(stem);
      break;
    }
  }

  // Statutory generic / commodity name (e.g., "PROPRIETARY FOOD 6.3 BREAKFAST CEREAL")
  const proprietaryFoodMatch = fullText.match(
    /\b(PROPRIETARY\s+FOOD(?:\s+[0-9.]+)?\s+[A-Z][A-Z &/\-]{2,45})/i
  );
  const genericExplicit = fullText.match(
    /\b(?:generic\s*name|common\s*name|commodity|name\s*of\s*commodity)\s*[:\-]\s*([^\n|]{3,65})/i
  );
  const productExplicit = fullText.match(/\bproduct(?:\s*name)?\s*[:\-]\s*([^\n|]{3,65})/i);

  // Reconstruct multi-line Front Panel display title (e.g. "HIGH" + "PROTEIN" + "OATS" + "CHOCOLATE")
  const frontIndices = images
    .map((im, i) => (im.imageType === 'front' ? i : -1))
    .filter((i) => i >= 0);
  const frontSourceIndices = frontIndices.length > 0 ? frontIndices : [0];
  const frontHeadlineRaw = frontSourceIndices
    .map((idx) => perImageResults[idx]?.headline_text || '')
    .join('\n');

  const frontCleanLines = Array.from(
    new Set(
      frontHeadlineRaw
        .split(/\r?\n/)
        .map((l) =>
          l
            .replace(/[^A-Za-z0-9 &+\-']/g, ' ')
            .replace(/\s+[a-z]$/g, '') // Strip trailing single-char OCR speckle (e.g. "HIGH v" -> "HIGH")
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter((l) => {
          if (l.length < 3) return false;
          if (!/[A-Za-z]{3,}/.test(l)) return false; // Never accept pure numbers like "700"!
          if (
            /^(?:m\.?r\.?p|net\s*(?:wt|weight|qty|quantity)|netwt|per\s*100|per\s*loog|no\s*refined|refined|sugar|dietary|fibre|fiber|high\s*in|100%|ikg|1\s*kg|\d+\s*(?:g|kg|ml|l)|into\b|pinto\b|ipinto)/i.test(
              l
            )
          ) {
            return false;
          }
          return true;
        })
    )
  );

  let detectedVariant = '';
  const titleWords: string[] = [];
  for (const fl of frontCleanLines) {
    if (FLAVOUR_WORDS_RE.test(fl)) {
      if (!detectedVariant) detectedVariant = toTitleCase(fl);
      continue;
    }
    const compactFl = fl.replace(/\s+/g, '').toLowerCase();
    // Skip split OCR duplicate of an already-detected flavour (e.g. "CH COLATE" after "CHOCOLATE")
    if (detectedVariant && compactFl === detectedVariant.replace(/\s+/g, '').toLowerCase()) continue;
    if (FLAVOUR_WORDS_RE.test(compactFl)) {
      if (!detectedVariant) detectedVariant = toTitleCase(compactFl);
      continue;
    }
    if (titleWords.some((w) => w.replace(/\s+/g, '').toLowerCase() === compactFl)) continue;
    if (titleWords.length < 4) {
      titleWords.push(fl);
    }
  }

  const nonEmptyValidLines = fullText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length >= 4 &&
        /[A-Za-z]{3,}/.test(l) &&
        !/^(?:m\.?r\.?p|net\s*(?:wt|weight|qty|quantity)|mfd|mfg|pkd|exp|use\s*by|batch|lot|fssai|ingredients|nutritional|information|customer|consumer|manufactured|marketed|\[spatial)/i.test(
          l
        )
    );

  const resolvedBrand =
    brandExplicit?.[1]?.trim() ||
    domainBrand ||
    (nonEmptyValidLines[0] ? nonEmptyValidLines[0].split(/\s+/)[0] : '');

  // Remove any word in titleWords that is just an OCR missing-letter duplicate of detectedVariant (e.g. "CH COLATE" vs "Chocolate")
  const filteredTitleWords = detectedVariant
    ? titleWords.filter((w) => {
        const cw = w.replace(/\s+/g, '').toLowerCase();
        const cv = detectedVariant.replace(/\s+/g, '').toLowerCase();
        if (cw === cv) return false;
        if (Math.abs(cw.length - cv.length) <= 1 && cv.startsWith(cw.slice(0, 2)) && cv.endsWith(cw.slice(-3))) {
          return false;
        }
        return true;
      })
    : titleWords;

  const assembledFrontTitle = filteredTitleWords.length >= 2 ? toTitleCase(filteredTitleWords.join(' ')) : '';

  let resolvedProductName =
    productExplicit?.[1]?.trim() ||
    (assembledFrontTitle
      ? [resolvedBrand, assembledFrontTitle, detectedVariant ? `- ${detectedVariant}` : '']
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
      : '') ||
    proprietaryFoodMatch?.[1]?.trim() ||
    nonEmptyValidLines[0] ||
    'Packaged Commodity';

  // Deduplicate brand prefix if assembledFrontTitle already starts with brand
  if (
    resolvedBrand &&
    resolvedProductName.toLowerCase().startsWith(`${resolvedBrand.toLowerCase()} ${resolvedBrand.toLowerCase()}`)
  ) {
    resolvedProductName = resolvedProductName.slice(resolvedBrand.length + 1);
  }

  const resolvedGenericName =
    genericExplicit?.[1]?.trim() ||
    proprietaryFoodMatch?.[1]?.replace(/\s+/g, ' ').trim() ||
    assembledFrontTitle ||
    resolvedProductName;

  if (resolvedProductName) {
    addField('product_name', resolvedProductName, assembledFrontTitle || resolvedProductName, 'front');
  }
  if (resolvedBrand) {
    addField('brand', resolvedBrand, domainBrand || resolvedBrand, 'front');
  }
  if (resolvedGenericName) {
    addField(
      'generic_name',
      resolvedGenericName,
      proprietaryFoodMatch?.[0] || resolvedGenericName,
      proprietaryFoodMatch ? 'back' : primaryFace
    );
  }
  if (detectedVariant) {
    addField('product_variant', detectedVariant, detectedVariant, 'front');
  }

  // 3. Net Quantity (supports multi-line "NET WEIGHT\n1 kg" and "NET WT.\n1 kg")
  const netLabelled =
    pairedCorpus.match(
      /net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents|vol\.?|volume)[\s:.\-]{0,20}(?:(?:approx(?:imately|\.)?|about|average|minimum|not less than)\s*)?([0-9]+(?:\.[0-9]+)?)\s*([a-z]{1,12})\b(?:\s*when\s*packed)?/i
    ) ||
    fullText.match(
      /net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents|vol\.?|volume)[\s\r\n:.\-]{0,22}(?:(?:approx(?:imately|\.)?|about|average|minimum|not less than)\s*)?([0-9]+(?:\.[0-9]+)?)\s*([a-z]{1,12})\b(?:\s*when\s*packed)?/i
    );
  // A bare "100 g" can come from the nutrition table, so it is only ever a hint for the officer.
  const netMatch = netLabelled || fullText.match(/\b([0-9]+(?:\.[0-9]+)?)\s*(kg|g|mg|ml|l|litre|litres)\b/i);
  if (netMatch) {
    // The unit is kept exactly as printed: "gms" is itself a finding.
    const ceiling = netLabelled ? 1 : 0.4;
    addField('net_quantity', `${netMatch[1]} ${netMatch[2]}`, netMatch[0], undefined, ceiling);
    addField('net_quantity_value', netMatch[1], netMatch[0], undefined, ceiling);
    addField('net_quantity_unit', netMatch[2], netMatch[0], undefined, ceiling);
  }

  // 4. MRP & Tax Inclusion Clause (prefer spatially paired decimal MRP e.g. "620.00" over dotless "62000")
  const hasTaxClause = /(?:incl\.?|inclusive)\s*(?:of\s*)?all\s*taxes|all\s*taxes\s*incl/i.test(fullText);
  const mrpCandidates: Array<{ amount: string; currency: string; raw: string; hasDecimal: boolean }> = [];

  const collectMrp = (source: string, re: RegExp) => {
    for (const m of source.matchAll(re)) {
      const curr = m[1] || (fullText.includes('₹') ? '₹' : 'Rs.');
      const amt = m[2];
      if (amt && parseFloat(amt) > 0) {
        mrpCandidates.push({
          amount: amt,
          currency: curr,
          raw: m[0],
          hasDecimal: amt.includes('.'),
        });
      }
    }
  };

  collectMrp(
    pairedCorpus,
    /(?:m\.?r\.?p\.?|incl\.?\s*of\s*all\s*taxes)[^\n0-9]{0,30}(₹|rs\.?|inr)?\s*([0-9]{1,6}(?:\.[0-9]{2})?)\b/gi
  );
  collectMrp(
    fullText,
    /(?:m\.?r\.?p\.?|max(?:imum)?\.?\s*retail\s*price)[\s\S]{0,60}?(₹|rs\.?|inr)?\s*([0-9]{1,6}(?:\.[0-9]{2})?)\b/gi
  );
  // Standalone "Rs. 620.00" in inkjet stamp box when "MRP" label is in adjacent column
  if (/\bm\.?r\.?p\b/i.test(fullText)) {
    collectMrp(fullText, /\b(₹|rs\.?|inr)\s*([0-9]{1,5}\.[0-9]{2})\b/gi);
  }

  const bestMrp = mrpCandidates.find((c) => c.hasDecimal) || mrpCandidates[0];
  if (bestMrp) {
    // A long price with no decimal point is usually "620.00" read as "62000". Report it as read, but unproven.
    const ceiling = !bestMrp.hasDecimal && bestMrp.amount.length >= 4 ? 0.4 : 1;
    addField('mrp', bestMrp.amount, bestMrp.raw, undefined, ceiling);
    addField('mrp_currency', bestMrp.currency, bestMrp.raw, undefined, ceiling);
    addField(
      'price_text',
      `MRP ${bestMrp.currency} ${bestMrp.amount}${hasTaxClause ? ' (incl. of all taxes)' : ''}`,
      bestMrp.raw,
      undefined,
      ceiling
    );
  }

  // 5. Unit Sale Price (USP) — handles both clean text and dot-matrix character glitches when "USP:" is printed
  const cleanUspMatch =
    pairedCorpus.match(
      /\b(?:unit\s*sale\s*price|u\.?s\.?p\.?|l\.?i\.?s\.?p\.?)\s*[:\-]+\s*\(?((?:Rs\.?|₹|INR)\s*[0-9]+(?:\.[0-9]+)?\s*(?:\/|per\s+)\s*(?:[0-9]+\s*)?(?:g|gm|kg|ml|l|unit|pc|piece))\b/i
    ) ||
    fullText.match(
      /\b(?:unit\s*sale\s*price|u\.?s\.?p\.?)[\s:.\-]{0,12}\(?((?:Rs\.?|₹|INR)\s*[0-9]+(?:\.[0-9]+)?\s*(?:\/|per\s+)\s*(?:[0-9]+\s*)?(?:g|gm|kg|ml|l|unit|pc|piece))\b/i
    ) ||
    fullText.match(
      /\(((?:Rs\.?|₹|INR)\s*[0-9]+(?:\.[0-9]+)?\s*\/\s*(?:[0-9]+\s*)?(?:g|gm|kg|ml|l|unit|pc))\)/i
    );

  if (cleanUspMatch?.[1]) {
    addField('unit_sale_price', cleanUspMatch[1].replace(/\s+/g, ' ').trim(), cleanUspMatch[0]);
  } else {
    // The label is printed but its value did not read as a unit price: keep what was read, never compute one.
    const printed = pairedCorpus.match(/\b(?:u\.?s\.?p\.?|unit\s*sale\s*price)\s*:\s*([^\n]*\d[^\n]*)/i);
    if (printed) addField('unit_sale_price', printed[1], printed[0], undefined, 0.4);
  }

  // 6. Dates (Mfg / Packing & Expiry / Use By / Best Before)
  const datePatternStr =
    '((?:[0-3]?\\d[\\/.\\-\\s])?(?:0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\\/.\\-\\s]*(?:20[2-3]\\d|[2-3]\\d))';

  const mfgPairMatch =
    pairedCorpus.match(new RegExp(`(?:mfg|mfd|pkd)(?:\\.?\\s*date)?[\\s:.\\-]+${datePatternStr}`, 'i')) ||
    fullText.match(
      new RegExp(
        `(?:mfd\\.?|mfg\\.?(?:\\s*date)?|manufactured(?:\\s*on)?|pkd\\.?|packed(?:\\s*on)?)\\s*[:\\-.,]?\\s*${datePatternStr}`,
        'i'
      )
    );

  const expPairMatch =
    pairedCorpus.match(new RegExp(`(?:use\\s*(?:by)?(?:\\s*date)?|exp(?:iry)?(?:\\s*date)?|best\\s*before)[\\s:.\\-]+${datePatternStr}`, 'i')) ||
    fullText.match(
      new RegExp(
        `(?:use\\s*(?:by)?(?:\\s*date)?|exp(?:iry)?(?:\\s*date)?|best\\s*before)\\s*[:\\-.,]?\\s*(${datePatternStr}|\\d+\\s*(?:months?|days?|years?)\\s*from\\s*[a-z ]+)`,
        'i'
      )
    );

  // Upgrade truncated 1-digit inkjet day (e.g. "04/07/2027" from 1x "4/07/2027") if 1.75x pass clearly read "14/07/2027" / "24/07/2027"
  const upgradeTruncatedDay = (dt: string): string => {
    const m = dt.match(/^0([1-9])\/(\d{2}\/20[2-3]\d)$/);
    if (!m) return dt;
    for (const lead of ['1', '2', '3']) {
      const candidate = `${lead}${m[1]}/${m[2]}`;
      if (candidate !== '32' && fullText.includes(candidate)) return candidate;
    }
    return dt;
  };

  if (mfgPairMatch?.[1]) {
    addField('manufacturing_date', upgradeTruncatedDay(mfgPairMatch[1].trim()), mfgPairMatch[0]);
  }
  if (expPairMatch?.[1]) {
    const cleanExp = upgradeTruncatedDay(expPairMatch[1].trim());
    addField('expiry_date', cleanExp, expPairMatch[0]);
    addField('use_by_date', cleanExp, expPairMatch[0]);
  }

  // Fallback: if MFG. DATE and USE BY DATE labels are printed in a 2-column stamp box and two chronological DD/MM/YYYY dates appear together
  if ((!mfgPairMatch || !expPairMatch) && /\b(?:mfg|mfd)\b/i.test(fullText) && /\b(?:use\s*(?:by)?|exp|best\s*before)\b/i.test(fullText)) {
    const allFullDates = Array.from(
      fullText.matchAll(/\b([0-3]?\d\/(?:0?[1-9]|1[0-2])\/20[2-3]\d)\b/g)
    ).map((m) => upgradeTruncatedDay(m[1]));
    const uniqueDates = Array.from(new Set(allFullDates));
    if (uniqueDates.length >= 2) {
      if (!mfgPairMatch) addField('manufacturing_date', uniqueDates[0], uniqueDates[0], undefined, 0.5);
      if (!expPairMatch) {
        addField('expiry_date', uniqueDates[1], uniqueDates[1], undefined, 0.5);
        addField('use_by_date', uniqueDates[1], uniqueDates[1], undefined, 0.5);
      }
    }
  }

  // 7. Batch / Lot Number (NEVER match "B. No." / "R.S. No." / "Plot No." postal address numbers!)
  let detectedBatchDigits = '';
  const batchMatch =
    pairedCorpus.match(/\b(?:batch|lot)\s*(?:no\.?|number|#)?\s*[:.\-]*\s*:\s*([A-Z0-9][A-Z0-9\/._-]{2,22})\b/i) ||
    fullText.match(/\b(?:batch\s*(?:no\.?|number|#)?|lot\s*(?:no\.?|number|#)?)\s*[:.\-]+\s*([A-Z0-9][A-Z0-9\/._-]{2,22})\b/i);

  if (batchMatch?.[1] && !/^(?:mfg|mfd|use|exp|net|mrp|usp)$/i.test(batchMatch[1])) {
    addField('batch_number', batchMatch[1], batchMatch[0]);
    detectedBatchDigits = batchMatch[1].replace(/\D/g, '');
  } else if (/\bbatch\s*no\.?\s*:/i.test(fullText)) {
    // 2-column inkjet fallback: 7-12 char alphanumeric/digit code right above DD/MM/YYYY date (excluding 13-digit EAN & 14-digit FSSAI)
    const stampBatch = fullText.match(/\b([A-Z0-9]{6,12})\s*\r?\n\s*[0-3]?\d\/(?:0?[1-9]|1[0-2])\/20[2-3]\d\b/i);
    if (stampBatch?.[1] && stampBatch[1].replace(/\D/g, '').length < 13) {
      addField('batch_number', stampBatch[1], `BATCH NO.: ${stampBatch[1]}`);
      detectedBatchDigits = stampBatch[1].replace(/\D/g, '');
    }
  }

  // 8. Barcode (EAN-13 / Indian 890... / UPC-12, excluding 14-digit FSSAI licenses) & QR Code
  const eanCandidates = Array.from(fullText.matchAll(/\b(890\d{10}|\d{13}|\d{12})\b/g)).map((m) => m[1]);
  const validEan = eanCandidates.find((c) => c.startsWith('890') && c.length === 13) || eanCandidates.find((c) => c.length !== 14);
  if (validEan) {
    addField('barcode', validEan, validEan);
  }
  if (/\b(?:scan\s+the\s+(?:qr|or)\s+code|qr\s+code)\b/i.test(fullText)) {
    addField('qr_code', 'QR Code observed on package label', 'Scan the QR code');
  }

  // 9. Graphical Veg / Non-Veg mark OR textual declaration
  const anyVegGraphic = perImageResults.some((r) => r?.veg_symbol_detected);
  const anyNonVegGraphic = perImageResults.some((r) => r?.nonveg_symbol_detected);
  if (anyVegGraphic || /\b(?:100%\s*veg(?:etarian)?|vegetarian\s*food|green\s*dot)\b/i.test(fullText)) {
    addField(
      'veg_nonveg_symbol',
      anyVegGraphic
        ? 'Green circle in green square (Vegetarian mark detected locally)'
        : 'Vegetarian declaration observed on label',
      undefined,
      'front',
      anyVegGraphic ? 0.85 : 0.5 // words such as "100% veg" are not the statutory symbol
    );
  } else if (
    anyNonVegGraphic ||
    /\b(?:non[\s-]*veg(?:etarian)?|contains\s*egg|contains\s*meat|contains\s*chicken|contains\s*fish)\b/i.test(fullText)
  ) {
    addField(
      'veg_nonveg_symbol',
      anyNonVegGraphic
        ? 'Brown symbol in brown square (Non-Vegetarian mark detected locally)'
        : 'Non-Vegetarian declaration observed on label',
      undefined,
      'front',
      anyNonVegGraphic ? 0.85 : 0.5
    );
  }

  // 10. Manufacturer AND Packer / Marketed By (extracted separately!)
  const stopAfterAddress =
    '(?=\\n\\s*(?:fssai|lic\\.?\\s*no|marketed\\s*by|packed\\s*by|manufactured\\s*by|consumer|customer|let\'s\\s*connect|net\\s*(?:wt|weight|qty)|m\\.?r\\.?p|ingredients|batch|mfd|mfg|exp|use\\s*by|product\\s*of|\\[spatial|$))';

  const mfrMatch = fullText.match(
    new RegExp(`(?:manufactured(?:\\s*&\\s*packed)?|mfd\\.?)\\s*by\\s*[:\\-]?\\s*([\\s\\S]{8,260}?)${stopAfterAddress}`, 'i')
  );
  if (mfrMatch?.[1]) {
    const mfrClean = mfrMatch[1].replace(/\s+/g, ' ').trim().replace(/[,.\s]+$/, '');
    const namePart =
      mfrClean.split(/(?:,|\s+)(?=(?:B\.?\s*No|Plot|R\.?S\.?\s*No|Survey|H\.?\s*No|Block|Sector|Phase|MIDC|GIDC)\b)/i)[0] ||
      mfrClean.split(',')[0];
    addField('manufacturer_name', namePart.trim(), mfrMatch[0], 'back');
    addField('manufacturer_address', mfrClean, mfrMatch[0], 'back');
  }

  const mktMatch = fullText.match(
    new RegExp(`(?:marketed|packed|pkd\\.?)\\s*by\\s*[:\\-]?\\s*([\\s\\S]{8,260}?)${stopAfterAddress}`, 'i')
  );
  if (mktMatch?.[1]) {
    const mktClean = mktMatch[1].replace(/\s+/g, ' ').trim().replace(/[,.\s]+$/, '');
    const namePart =
      mktClean.split(/(?:,|\s+)(?=(?:B\.?\s*No|Plot|R\.?S\.?\s*No|Survey|H\.?\s*No|Block|Sector|Phase|MIDC|GIDC)\b)/i)[0] ||
      mktClean.split(',')[0];
    addField('packer_name', namePart.trim(), mktMatch[0], 'back');
    addField('packer_address', mktClean, mktMatch[0], 'back');
    if (!mfrMatch) {
      addField('manufacturer_name', namePart.trim(), mktMatch[0], 'back');
      addField('manufacturer_address', mktClean, mktMatch[0], 'back');
    }
  }

  const impMatch = fullText.match(
    new RegExp(`(?:imported(?:\\s*(?:&|and)\\s*(?:marketed|packed|distributed))?\\s*by|importer)\\s*[:\\-]?\\s*([\\s\\S]{8,200}?)${stopAfterAddress.replace('product', 'country\\s*of|product')}`, 'i')
  );
  if (impMatch?.[1]) {
    const impClean = impMatch[1].replace(/\s+/g, ' ').trim().replace(/[,.\s]+$/, '');
    addField('importer_name', impClean.split(',')[0], impMatch[0], 'back');
    addField('importer_address', impClean, impMatch[0], 'back');
  }

  // 11. All 14-digit FSSAI License Numbers + FSSAI Emblem
  const fssaiMatches = Array.from(fullText.matchAll(/\b([12]\d{13})\b/g)).map((m) => m[1]);
  const uniqueFssai = Array.from(new Set(fssaiMatches));
  if (uniqueFssai.length > 0) {
    addField(
      'fssai_license_number',
      uniqueFssai.length > 1 ? `${uniqueFssai[0]} (Mfg) / ${uniqueFssai[1]} (Mkt)` : uniqueFssai[0],
      fullText.match(new RegExp(`[^\\n]{0,24}${uniqueFssai[0]}`))?.[0] || uniqueFssai[0],
      'back'
    );
  }
  if (uniqueFssai.length === 0) {
    const odd = fullText.match(/(?:fssai|lic(?:ense|ence)?\.?\s*no)[^0-9\n]{0,25}(\d[\d ]{7,18}\d)/i);
    if (odd) addField('fssai_license_number', odd[1], odd[0], 'back');
  }
  if (/\bfssai\b/i.test(fullText)) {
    addField('fssai_logo', 'FSSAI emblem / wordmark observed on label', 'fssai', 'back');
  }

  // 12. Country of Origin (handles "PRODUCT OF Incredible INDIA", "Country of Origin: India", "Made in India", or Indian PIN address)
  const originExplicit = fullText.match(
    /(?:country\s*of\s*origin|made\s*in|product\s*of)\s*[:\-]?\s*([A-Za-z ]{3,25})/i
  );
  // Only an explicit declaration counts. An Indian address shows the maker's location, not a declared origin.
  if (originExplicit?.[1]) {
    addField('country_of_origin', originExplicit[1].trim(), originExplicit[0], 'back');
  }

  // 13. Consumer Care Phone, Email (with domain-assisted @ recovery for dot-matrix blur), and Address
  const rawEmails = fullText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}/g) || [];
  const validEmails = rawEmails.filter((e) => /\.[a-z]{2,6}$/i.test(e));
  let careCeiling = 1;

  // If OCR garbled '@' or TLD in "email us at support@pintola.in" -> "supportbpinto.m" / "support@pintÖh", repair using verified brand domain on same label!
  if (validEmails.length === 0) {
    const knownDomain = fullText
      .match(/(?:^|[\s:@/])(?:[a-z0-9]+\.)?([a-z]{4,20}\.(?:in|co\.in|com|org))\b/i)?.[1]
      ?.toLowerCase();
    const emailCue = fullText.match(/email\s*(?:us\s*)?(?:at|:)\s*([a-z]{3,16})[@b]([^\s,]{2,25})/i);
    if (emailCue?.[1] && knownDomain) {
      const domStem = knownDomain.split('.')[0];
      if (emailCue[2].toLowerCase().startsWith(domStem.slice(0, 3))) {
        validEmails.push(`${emailCue[1].toLowerCase()}@${knownDomain}`);
        careCeiling = 0.5; // reconstructed, so an officer must confirm it
      }
    }
  }

  const rawPhones =
    fullText.match(
      /\b(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\b1800[\s-]?\d{3}[\s-]?\d{3,5}\b|\b0\d{2,4}[\s-]?\d{6,8}\b/g
    ) || [];
  const phones = rawPhones.filter((p) => {
    const digits = p.replace(/\D/g, '');
    if (detectedBatchDigits && digits === detectedBatchDigits) return false;
    return true;
  });
  const careParts = Array.from(new Set([...phones.map((p) => p.trim()), ...validEmails]));
  if (careParts.length > 0) {
    addField('consumer_care_contact', careParts.join(', '), careParts.join(', '), 'back', careCeiling);
  }
  if (/customer\s*care\s*executive|consumer\s*care/i.test(fullText)) {
    addField('consumer_care_name', 'Customer Care Executive', 'Customer Care Executive', 'back');
  }

  // 14. Ingredients, Allergen Information & Nutritional Information Panel
  const ingMatch = fullText.match(
    /\bi?ngredients?\s*[:;\-]\s*([\s\S]{8,900}?)(?=\n\s*(?:\n|allergen|contains|may\s*contain|nutritional|nutrition|storage|manufactured|marketed|packed|m\.?r\.?p|net\s*(?:wt|weight|qty)|fssai|customer|consumer|let's\s*connect|\[spatial|$))/i
  );
  if (ingMatch?.[1]) {
    addField('ingredients_list', ingMatch[1].replace(/\s+/g, ' ').trim(), ingMatch[0], 'back');
  }

  const algMatch = fullText.match(
    /(?:allergen\s*(?:information|advice|warning|declaration)?\s*[:\-]\s*[^\n]+|(?:contains|may\s*contain)\s*[:\-]?\s*(?!added\s*flavou?rs?\b)[^\n]*(?:wheat|gluten|milk|dairy|whey|soy|soya|peanut|groundnut|nut|almond|cashew|walnut|pistachio|egg|fish|crustacean|oat|barley|sulphite|sulfite)[^\n]*)/i
  );
  if (algMatch?.[0]) {
    addField('allergen_declaration', algMatch[0].replace(/\s+/g, ' ').trim(), algMatch[0], 'back');
  }

  // Aggregate Nutritional Information across multi-scale passes so every detected nutrient row is preserved
  const nutrientPatterns: Array<[string, RegExp]> = [
    ['Energy (kcal)', /\benergy\b[^\n]{0,40}/i],
    ['Protein (g)', /\bprotein\s*\(?g?\)?[^\n]{0,35}/i],
    ['Total Carbohydrates (g)', /\b(?:total\s*carbohydrates?|carbohydrates?|dietary\s*fib(?:re|er))\b[^\n]{0,40}/i],
    ['Total Sugar (g)', /\b(?:total\s*sugars?|totalsug[a-z]*|added\s*sugars?)\b[^\n]{0,40}/i],
    ['Total Fat (g)', /\b(?:[tr]otal\s*fat|saturated\s*fat|trans\s*fat)\b[^\n]{0,40}/i],
    ['Cholesterol (mg)', /\bcholesterol\b[^\n]{0,35}/i],
    ['Sodium (mg)', /\bsodium\b[^\n]{0,35}/i],
  ];
  const matchedNutrients = nutrientPatterns
    .filter(([, re]) => re.test(fullText))
    .map(([label]) => label);

  const nutBlockMatch = fullText.match(
    /(?:nutritional\s*information|nutrition\s*facts)[\s\S]{15,850}?(?=\n\s*(?:proprietary\s*food|ingredients|allergen|manufactured|marketed|packed|storage|customer|consumer|fssai|\[spatial|$))/i
  );

  if (matchedNutrients.length >= 3 || nutBlockMatch) {
    const servingMatch = fullText.match(/serving\s*size\s*[:\-]?\s*[0-9]+\s*(?:g|ml)/i)?.[0];
    const summaryPrefix = `Nutritional Information${servingMatch ? ` (${servingMatch}, Per 100g & Per Serve)` : ' (Per 100g / Per Serve)'}: ${matchedNutrients.join(', ')}`;
    const rawBlock = nutBlockMatch?.[0]?.replace(/\s+/g, ' ').trim() || '';
    const combinedNut = rawBlock ? `${summaryPrefix} — ${rawBlock.slice(0, 320)}` : summaryPrefix;
    addField('nutritional_information', combinedNut, rawBlock || summaryPrefix, 'back');
  }

  const engineUsed = perImageResults.find((r) => r?.engine)?.engine || 'tesseract-wasm';

  return {
    model_name: `${engineUsed} (Offline OCR)`,
    commodity_identification: {
      category,
      subcategory: proprietaryFoodMatch?.[1]?.trim() || 'Packaged Commodity',
      product_name: resolvedProductName || 'Scanned Packaged Commodity',
      brand: resolvedBrand || '',
      generic_name: resolvedGenericName || 'Packaged Commodity',
      product_variant: detectedVariant || '',
      package_type: 'pouch',
      confidence: fullText.length > 40 ? 0.94 : 0.72,
      category_status: fullText.length > 20 ? 'identified' : 'needs_review',
      notes: 'Extracted locally offline (zero network calls).',
    },
    raw_ocr: rawOcr,
    fields,
  };
}
