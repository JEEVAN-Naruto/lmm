# Truth_in v2: what was built, and its limits

| Stage | Before | Now | Main files |
|---|---|---|---|
| 1 Capture | Single frame, no hash, no GPS | Guided surfaces, 5-frame burst, glare-complement frame, SHA-256, GPS, IST/UTC, optional EAN-13 pre-fill | `CameraCaptureView`, `captureMetadata`, `imageQuality` |
| 2 Quality gate | Size warning only | PASS / ENHANCE / HARD_REJECT, restoration on a copy, retake or "physically illegible pack" | `api/_lib/enhance.ts` |
| 3 Extract | One pass, fixed confidence, no location | Boxes, real confidence, second look at native resolution, disagreement detection | `api/_lib/extraction.ts`, `vision.ts`, `tesseractOcr.ts` |
| 4 Review | Read-only results | Original / enhanced crops, reason codes, tamper checklist | `FieldReviewPanel`, `reviewPolicy` |
| 5 Rules | Could fail a pack on missing or misread text | Rulepacks, single verdict gate, date math, corrected clauses | `rulesEngine`, `seedData` |
| 6 Report | Text table | Premises, evidence thumbnails, unverified list, custody table | `reportGenerator` |
| 7 Audit | None | Hash-chained append-only log, finalization lock, Supabase RLS | `auditLog.ts`, `truth_in_v2.sql` |
| Offline | Failed writes were lost silently | Durable queue, idempotent retry, automatic extraction on reconnect | `syncQueue`, `syncService` |

## Restoration steps

Auto-orientation, perspective or rotation deskew, highlight attenuation, CLAHE on the Lab lightness channel, bilateral denoise, unsharp mask. Stamps get two further treatments at crop level: dot fusing and a black-hat threshold. OpenCV.js has no non-local-means filter, so bilateral is used. Nothing generates pixels, and print hidden by full glare stays lost.

## Known limits

- **Offline OCR is weak on real glossy packs.** It sends most fields to the officer instead of guessing. The vision model is the intended reader for field use.
- **The Groq path is tested against a mock server only.** It needs a run with a real key and real labels.
- **Windows OCR is unchanged but was not run here.** Word boxes and confidences come from the bundled OCR on every platform.
- **Sign-in is demo grade.** The app opens as a default officer, and the seeded accounts accept any password of six or more characters. The audit log records whoever is signed in, so fix this before relying on it as evidence.
- **The local audit log is tamper-evident, not tamper-proof.** Someone who controls the machine could rebuild the whole chain. Printing the head hash in each report, or using Supabase, guards against that.
- **Photos chosen from a gallery** carry the time and place of import, and the report says so.
- **Legal text:** clauses were checked against the consolidated Rules (to February 2026) and the FSSAI compendium (Version IX). Have a legal officer approve the rulepacks before enforcement use.
