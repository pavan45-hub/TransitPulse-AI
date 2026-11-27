/**
 * Compact pure-JS QR Code (Version 2-L / 3-L, Byte mode, Reed-Solomon ECC)
 * Renders a scannable QR code onto a <canvas> with zero external dependencies.
 */
(function (global) {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version 3-L (29x29): 55 data codewords, 15 EC codewords
  const VERSION = 3;
  const SIZE = 29;
  const DATA_CODEWORDS = 55;
  const EC_CODEWORDS = 15;

  function makeDataCodewords(text) {
    const bytes = new TextEncoder().encode(text.slice(0, 50));
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >> i) & 1);
      }
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    pushBits(0, Math.min(4, DATA_CODEWORDS * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let val = 0;
      for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
      codewords.push(val);
    }
    const padBytes = [0xec, 0x11];
    let p = 0;
    while (codewords.length < DATA_CODEWORDS) {
      codewords.push(padBytes[p % 2]);
      p++;
    }
    const ec = rsEncode(new Uint8Array(codewords), EC_CODEWORDS);
    return [...codewords, ...ec];
  }

  function buildMatrix(text) {
    const grid = Array.from({ length: SIZE }, () => new Int8Array(SIZE).fill(-1));
    const reserved = Array.from({ length: SIZE }, () => new Uint8Array(SIZE));

    function setFinder(r, c) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= SIZE || cc < 0 || cc >= SIZE) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          grid[rr][cc] = inBox && (onBorder || inCenter) ? 1 : 0;
          reserved[rr][cc] = 1;
        }
      }
    }

    function setAlignment(r, c) {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const onEdge = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          grid[r + dr][c + dc] = onEdge || (dr === 0 && dc === 0) ? 1 : 0;
          reserved[r + dr][c + dc] = 1;
        }
      }
    }

    setFinder(0, 0);
    setFinder(0, SIZE - 7);
    setFinder(SIZE - 7, 0);
    setAlignment(22, 22);

    // Timing patterns
    for (let i = 8; i < SIZE - 8; i++) {
      grid[6][i] = i % 2 === 0 ? 1 : 0;
      reserved[6][i] = 1;
      grid[i][6] = i % 2 === 0 ? 1 : 0;
      reserved[i][6] = 1;
    }

    // Dark module + format reservation
    grid[SIZE - 8][8] = 1;
    reserved[SIZE - 8][8] = 1;
    for (let i = 0; i < 9; i++) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
    for (let i = 0; i < 8; i++) {
      reserved[8][SIZE - 1 - i] = 1;
      reserved[SIZE - 1 - i][8] = 1;
    }

    // Place data bits (mask 0: (r + c) % 2 === 0)
    const allBytes = makeDataCodewords(text);
    const bitStream = [];
    for (const byte of allBytes) {
      for (let b = 7; b >= 0; b--) bitStream.push((byte >> b) & 1);
    }

    let bitIdx = 0;
    let dirUp = true;
    for (let col = SIZE - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < SIZE; i++) {
        const r = dirUp ? SIZE - 1 - i : i;
        for (const c of [col, col - 1]) {
          if (!reserved[r][c]) {
            const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
            grid[r][c] = ((r + c) % 2 === 0 ? bit ^ 1 : bit);
          }
        }
      }
      dirUp = !dirUp;
    }

    // Format string for ECC Level L (01), Mask 0 (000) -> 0x77c4 (15 bits)
    const formatBits = 0b111011111000100;
    for (let i = 0; i < 15; i++) {
      const bit = (formatBits >> (14 - i)) & 1;
      if (i < 6) grid[i][8] = bit;
      else if (i < 8) grid[i + 1][8] = bit;
      else grid[SIZE - 15 + i][8] = bit;

      if (i < 8) grid[8][SIZE - 1 - i] = bit;
      else if (i < 9) grid[8][7] = bit;
      else grid[8][14 - i] = bit;
    }

    return grid;
  }

  function renderQR(canvas, text) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const matrix = buildMatrix(text || 'BP-2026');
    const w = canvas.width;
    const quiet = 2;
    const cell = Math.floor(w / (SIZE + quiet * 2));
    const offset = Math.floor((w - cell * SIZE) / 2);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (matrix[r][c] === 1) {
          ctx.fillRect(offset + c * cell, offset + r * cell, cell, cell);
        }
      }
    }
  }

  global.TransitQR = { renderQR, buildMatrix };
})(window);
