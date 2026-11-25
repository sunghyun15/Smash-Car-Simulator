import * as THREE from 'three';

function configureColorTexture(tex: THREE.CanvasTexture, anisotropy: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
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
  ctx.fillStyle = '#333842';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle dual tire-track darkening
  ctx.fillStyle = 'rgba(20, 24, 30, 0.22)';
  ctx.fillRect(36, 0, 44, 256);
  ctx.fillRect(176, 0, 44, 256);

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const shade = 44 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt expansion seam
  ctx.fillStyle = 'rgba(24, 28, 34, 0.45)';
  ctx.fillRect(0, 126, 256, 2);

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 16, 16);
}

export function createBuildingFacadeTexture(
  wallHex: string,
  windowHex: string,
  anisotropy: number,
  repeatX = 2,
  repeatY = 3,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 256, 256);

  // Architectural concrete panel seams
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Window bays (4x4 grid per tile) with glass gradient & occasional warm interior light
  const cols = 4;
  const rows = 4;
  const padX = 12;
  const padY = 12;
  const cellW = 256 / cols;
  const cellH = 256 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + padX * 0.5;
      const wy = r * cellH + padY * 0.5;
      const ww = cellW - padX;
      const wh = cellH - padY;

      // Dark window frame
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Lit vs sky-reflective window pane
      const isWarmLit = ((r * 7 + c * 13) % 5) === 0;
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (isWarmLit) {
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(1, '#f59e0b');
      } else {
        grad.addColorStop(0, '#e0f2fe');
        grad.addColorStop(1, windowHex);
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);

      // Diagonal glass highlight glint
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww * 0.55, wy);
      ctx.lineTo(wx, wy + wh * 0.55);
      ctx.closePath();
      ctx.fill();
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

  // Side safety stripes
  ctx.fillStyle = '#facc15';
  ctx.fillRect(10, 0, 10, 256);
  ctx.fillRect(236, 0, 10, 256);

  // Bright directional chevrons pointing forward along ramp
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
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);

  // Paving tile grid
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 3;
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
  // Subtle paving speckle
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? '#e2e8f0' : '#b4c0cf';
    ctx.fillRect(Math.random() * 254, Math.random() * 254, 2, 2);
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 12, 12);
}

export function createCourtTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  // Terracotta court surface with blue painted keys
  ctx.fillStyle = '#c2593f';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 488, 232);
  // Center circle + half-court line
  ctx.beginPath();
  ctx.moveTo(256, 12);
  ctx.lineTo(256, 244);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 128, 36, 0, Math.PI * 2);
  ctx.stroke();
  // Keys
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(12, 82, 86, 92);
  ctx.fillRect(414, 82, 86, 92);
  ctx.strokeRect(12, 82, 86, 92);
  ctx.strokeRect(414, 82, 86, 92);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 1, 1);
}

export function createGrassTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#62b356';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#57a64b';
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      if (((x + y) / 32) % 2 === 0) {
        ctx.fillRect(x, y, 32, 32);
      }
    }
  }
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? '#74c668' : '#4f9943';
    ctx.fillRect(Math.random() * 250, Math.random() * 250, 4, 4);
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 16, 16);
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

export function createSignTexture(text: string, bg: string, fg: string, accent: string, anisotropy: number): THREE.CanvasTexture {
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
