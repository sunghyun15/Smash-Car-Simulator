import * as THREE from 'three';

export type ArchitecturalStyle = 'curtain_wall' | 'art_deco' | 'masonry' | 'residential' | 'industrial';

function configureColorTexture(
  tex: THREE.CanvasTexture,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#363c46';
  ctx.fillRect(0, 0, 256, 256);

  // Fine mineral aggregate speckle without distracting tile bands
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const shade = 48 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
    ctx.fillRect(x, y, 2, 2);
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 12, 12);
}

export function createBuildingFacadeTexture(
  wallHex: string,
  windowHex: string,
  anisotropy: number,
  repeatX = 2,
  repeatY = 3,
  style: ArchitecturalStyle = 'curtain_wall',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  if (style === 'curtain_wall') {
    // Sleek modern glass skyscraper curtain-wall with dark aluminum mullions & spandrel bands
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 512, 512);

    const cols = 6;
    const rows = 6;
    const cellW = 512 / cols;
    const cellH = 512 / rows;

    for (let r = 0; r < rows; r++) {
      // Horizontal floor spandrel beam
      ctx.fillStyle = wallHex;
      ctx.fillRect(0, r * cellH, 512, cellH * 0.24);
      ctx.fillStyle = 'rgba(15,23,42,0.28)';
      ctx.fillRect(0, r * cellH + cellH * 0.22, 512, 3);

      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + 5;
        const wy = r * cellH + cellH * 0.26;
        const ww = cellW - 10;
        const wh = cellH * 0.70;

        const lit = ((r * 11 + c * 7) % 7) === 0;
        const g = ctx.createLinearGradient(wx, wy, wx + ww * 0.3, wy + wh);
        if (lit) {
          g.addColorStop(0, '#fef3c7');
          g.addColorStop(1, '#fbbf24');
        } else {
          g.addColorStop(0, '#bae6fd');
          g.addColorStop(0.55, windowHex);
          g.addColorStop(1, '#1e3a5f');
        }
        ctx.fillStyle = g;
        ctx.fillRect(wx, wy, ww, wh);

        // Subtle interior venetian blind horizontal lines
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(wx, wy, ww, wh * 0.22);
        // Diagonal sky reflection sheen
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + ww * 0.65, wy);
        ctx.lineTo(wx, wy + wh * 0.65);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (style === 'art_deco') {
    // Classic stepped Art Deco limestone/terracotta piers with recessed vertical window bays
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 512, 512);

    const cols = 4;
    const rows = 5;
    const cellW = 512 / cols;
    const cellH = 512 / rows;

    // Vertical stone pilasters between bays
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(c * cellW + 2, 0, 8, 512);
      ctx.fillStyle = 'rgba(15,23,42,0.16)';
      ctx.fillRect((c + 1) * cellW - 10, 0, 8, 512);
    }

    for (let r = 0; r < rows; r++) {
      // Ornamental horizontal spandrel frieze
      ctx.fillStyle = 'rgba(15,23,42,0.22)';
      ctx.fillRect(0, r * cellH, 512, 6);
      for (let c = 0; c < cols; c++) {
        const bx = c * cellW + 18;
        const by = r * cellH + 14;
        const bw = cellW - 36;
        const bh = cellH - 22;

        // Recessed stone frame & bronze mullion
        ctx.fillStyle = '#334155';
        ctx.fillRect(bx - 3, by - 3, bw + 6, bh + 6);

        // Twin paired vertical windows
        const paneW = (bw - 6) * 0.5;
        for (let p = 0; p < 2; p++) {
          const px = bx + p * (paneW + 6);
          const lit = ((r * 5 + c * 9 + p) % 6) === 0;
          const grad = ctx.createLinearGradient(px, by, px, by + bh);
          grad.addColorStop(0, lit ? '#fef08a' : '#cbd5e1');
          grad.addColorStop(1, lit ? '#f59e0b' : windowHex);
          ctx.fillStyle = grad;
          ctx.fillRect(px, by, paneW, bh);
        }
      }
    }
  } else if (style === 'masonry') {
    // Architectural brick/sandstone facade with window sills, lintels & mullion crosses
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle stone/brick coursing lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 512; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    const cols = 4;
    const rows = 4;
    const cellW = 512 / cols;
    const cellH = 512 / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + 24;
        const wy = r * cellH + 22;
        const ww = cellW - 48;
        const wh = cellH - 42;

        // Stone lintel & sill
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(wx - 6, wy - 8, ww + 12, 8);
        ctx.fillRect(wx - 6, wy + wh, ww + 12, 7);

        // Dark outer casement
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(wx - 2, wy, ww + 4, wh);

        const lit = ((r * 3 + c * 7) % 5) === 0;
        const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, lit ? '#fef3c7' : '#dbeafe');
        grad.addColorStop(1, lit ? '#d97706' : windowHex);
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);

        // Cross-bar window muntins
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        ctx.fillRect(wx, wy + wh * 0.48, ww, 4);
      }
    }
  } else if (style === 'residential') {
    // Modern mixed-use residential facade with wide balcony glazing & warm louvers
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 512, 512);

    const cols = 3;
    const rows = 4;
    const cellW = 512 / cols;
    const cellH = 512 / rows;

    for (let r = 0; r < rows; r++) {
      // Horizontal floor slab line
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, (r + 1) * cellH - 10, 512, 10);
      ctx.fillStyle = 'rgba(15,23,42,0.18)';
      ctx.fillRect(0, (r + 1) * cellH - 12, 512, 2);

      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + 18;
        const wy = r * cellH + 16;
        const ww = cellW - 36;
        const wh = cellH - 34;

        ctx.fillStyle = '#334155';
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        const lit = ((r * 7 + c * 5) % 4) === 0;
        ctx.fillStyle = lit ? '#fde68a' : windowHex;
        ctx.fillRect(wx, wy, ww, wh);

        // Sliding door divider & glass balcony rail
        ctx.fillStyle = '#475569';
        ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.fillRect(wx - 4, wy + wh * 0.62, ww + 8, wh * 0.38);
      }
    }
  } else {
    // Industrial corrugated steel warehouse siding with clerestory top windows
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 512, 512);

    for (let x = 0; x < 512; x += 16) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, 0, 6, 512);
      ctx.fillStyle = 'rgba(15,23,42,0.16)';
      ctx.fillRect(x + 8, 0, 6, 512);
    }
    // Horizontal steel girts
    ctx.fillStyle = 'rgba(15,23,42,0.28)';
    for (let y = 128; y < 512; y += 128) {
      ctx.fillRect(0, y, 512, 8);
    }
    // Clerestory ribbon windows along top bay
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(c * 128 + 14, 34, 100, 44);
      ctx.fillStyle = '#93c5fd';
      ctx.fillRect(c * 128 + 18, 38, 92, 36);
    }
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, repeatX, repeatY);
}

export function createRampChevronTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5c6470';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#facc15';
  ctx.fillRect(10, 0, 10, 256);
  ctx.fillRect(236, 0, 10, 256);

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const cy of [88, 200]) {
    ctx.beginPath();
    ctx.moveTo(74, cy + 32);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(182, cy + 32);
    ctx.stroke();
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 1, 3);
}

export function createSidewalkTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d3dbe5';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#aeb9c7';
  ctx.lineWidth = 2;
  for (let p = 0; p <= 256; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }
  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? '#e2e8f0' : '#bcc6d4';
    ctx.fillRect(Math.random() * 254, Math.random() * 254, 2, 2);
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 10, 10);
}

export function createCourtTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c2593f';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 488, 232);
  ctx.beginPath();
  ctx.moveTo(256, 12);
  ctx.lineTo(256, 244);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 128, 36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(12, 82, 86, 92);
  ctx.fillRect(414, 82, 86, 92);
  ctx.strokeRect(12, 82, 86, 92);
  ctx.strokeRect(414, 82, 86, 92);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 1, 1);
}

export function createMallTileTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f3efe6';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#dfd8ca';
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      if (((x + y) / 64) % 2 === 0) {
        ctx.fillRect(x, y, 64, 64);
      }
    }
  }
  ctx.strokeStyle = '#c8bfb0';
  ctx.lineWidth = 2;
  for (let p = 0; p <= 256; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 8, 8);
}

export function createParkingFloorTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6c737d';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 700; i++) {
    const shade = 98 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  ctx.fillStyle = '#facc15';
  ctx.fillRect(8, 0, 8, 256);
  ctx.fillRect(240, 0, 8, 256);
  ctx.fillRect(124, 0, 8, 48);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 6, 4);
}

export function createSignTexture(
  text: string,
  bg: string,
  fg: string,
  accent: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = fg;
  ctx.font = '900 54px "Chakra Petch", "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10, 15, 25, 0.72)');
  grad.addColorStop(0.6, 'rgba(10, 15, 25, 0.3)');
  grad.addColorStop(1, 'rgba(10, 15, 25, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
