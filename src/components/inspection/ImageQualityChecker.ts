export interface ImageQualityResult {
  isValid: boolean;
  width: number;
  height: number;
  fileSize: number;
  mimeType: string;
  warning?: string;
}

/**
 * Analyzes an image file or blob for statutory label inspection suitability.
 * Checks dimensions, file size, and format.
 */
export async function checkImageQuality(fileOrBlob: Blob | File): Promise<ImageQualityResult> {
  const mimeType = fileOrBlob.type || 'image/jpeg';
  const fileSize = fileOrBlob.size;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(fileOrBlob);

    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      URL.revokeObjectURL(objectUrl);

      let warning: string | undefined;

      if (width < 300 || height < 300) {
        warning = 'Low resolution: Image is smaller than 300px. Fine statutory text (MRP, batch code, expiry) may be difficult to read.';
      } else if (fileSize < 8 * 1024) {
        warning = 'Small file size: Image compression is very high. Statutory fine print may appear blurry.';
      } else if (fileSize > 20 * 1024 * 1024) {
        warning = 'Large file size: Exceeds 20MB. Upload may take longer over mobile field connections.';
      }

      resolve({
        isValid: true,
        width,
        height,
        fileSize,
        mimeType,
        warning,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        isValid: false,
        width: 0,
        height: 0,
        fileSize,
        mimeType,
        warning: 'Invalid image format or corrupt file data.',
      });
    };

    img.src = objectUrl;
  });
}
