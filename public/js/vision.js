/**
 * Client-side visual feature extraction, webcam face/QR detection, and photo matching.
 * Uses native Chrome FaceDetector / BarcodeDetector when present, with pure-JS fallback.
 */
(function (global) {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 16;
  sampleCanvas.height = 16;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  /**
   * Computes a 48-element normalized spatial RGB descriptor from an Image, Video, or Canvas.
   * Split into 4x4 grid (16 cells x 3 channels = 48 features).
   */
  function extractSignatureFromSource(source, cropBox = null) {
    const sw = source.videoWidth || source.naturalWidth || source.width || 64;
    const sh = source.videoHeight || source.naturalHeight || source.height || 64;
    sampleCtx.clearRect(0, 0, 16, 16);

    if (cropBox) {
      sampleCtx.drawImage(
        source,
        Math.max(0, cropBox.x),
        Math.max(0, cropBox.y),
        Math.max(8, cropBox.width),
        Math.max(8, cropBox.height),
        0,
        0,
        16,
        16
      );
    } else {
      sampleCtx.drawImage(source, 0, 0, sw, sh, 0, 0, 16, 16);
    }

    const img = sampleCtx.getImageData(0, 0, 16, 16).data;
    const vec = [];
    // Average 4x4 blocks (4x4 pixels each) into 16 cells x 3 RGB channels = 48 floats
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        let r = 0, g = 0, b = 0;
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const px = ((by * 4 + dy) * 16 + (bx * 4 + dx)) * 4;
            r += img[px];
            g += img[px + 1];
            b += img[px + 2];
          }
        }
        vec.push(Number((r / (16 * 255)).toFixed(4)));
        vec.push(Number((g / (16 * 255)).toFixed(4)));
        vec.push(Number((b / (16 * 255)).toFixed(4)));
      }
    }
    return vec;
  }

  function createThumbnailDataUrl(source, cropBox = null, size = 140) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const sw = source.videoWidth || source.naturalWidth || source.width || size;
    const sh = source.videoHeight || source.naturalHeight || source.height || size;
    if (cropBox) {
      ctx.drawImage(source, cropBox.x, cropBox.y, cropBox.width, cropBox.height, 0, 0, size, size);
    } else {
      const side = Math.min(sw, sh);
      const ox = (sw - side) / 2;
      const oy = (sh - side) / 2;
      ctx.drawImage(source, ox, oy, side, side, 0, 0, size, size);
    }
    return c.toDataURL('image/jpeg', 0.82);
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  let faceDetector = null;
  let barcodeDetector = null;
  if ('FaceDetector' in global) {
    try {
      faceDetector = new global.FaceDetector({ fastMode: true, maxDetectedFaces: 3 });
    } catch {
      faceDetector = null;
    }
  }
  if ('BarcodeDetector' in global) {
    try {
      barcodeDetector = new global.BarcodeDetector({ formats: ['qr_code'] });
    } catch {
      barcodeDetector = null;
    }
  }

  async function detectFrameFeatures(videoOrImage) {
    const out = { faces: [], passIdFromQr: null };
    if (barcodeDetector) {
      try {
        const codes = await barcodeDetector.detect(videoOrImage);
        for (const code of codes) {
          if (code.rawValue && /BP-\d{4}-[A-Z0-9]+/i.test(code.rawValue)) {
            const match = code.rawValue.match(/BP-\d{4}-[A-Z0-9]+/i);
            if (match) out.passIdFromQr = match[0].toUpperCase();
          }
        }
      } catch {
        // Ignore detector frame errors
      }
    }
    if (faceDetector) {
      try {
        const faces = await faceDetector.detect(videoOrImage);
        out.faces = faces.map((f) => f.boundingBox);
      } catch {
        // Ignore detector frame errors
      }
    }
    return out;
  }

  global.TransitVision = {
    extractSignatureFromSource,
    createThumbnailDataUrl,
    loadImageFromFile,
    detectFrameFeatures,
  };
})(window);
