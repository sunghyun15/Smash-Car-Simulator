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

function canvasTexture(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function seededRandom(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function grain(ctx: CanvasRenderingContext2D, size: number, count: number, random: () => number, strength = 0.06): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = random() > 0.5 ? 'rgba(255,248,228,' + strength + ')' : 'rgba(36,35,32,' + strength + ')';
    ctx.fillRect(random() * size, random() * size, 0.6 + random() * 1.5, 0.6 + random() * 1.5);
  }
}

export function createAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const size=64,{canvas,ctx}=canvasTexture(size),random=seededRandom(107);
  ctx.fillStyle='#616967';ctx.fillRect(0,0,size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const shade=Math.floor(77+random()*42);
    ctx.fillStyle='rgb('+shade+','+(shade+7)+','+(shade+5)+')';ctx.fillRect(x,y,1,1);
    if(random()<.07){ctx.fillStyle='rgba(208,204,180,.3)';ctx.fillRect(x,y,1,1);}
  }
  const texture=configureColorTexture(new THREE.CanvasTexture(canvas),anisotropy);
  texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  return texture;
}

export function createBarkTexture(anisotropy: number): THREE.CanvasTexture {
  const { canvas, ctx } = canvasTexture(256);
  const random = seededRandom(311);
  ctx.fillStyle = '#957253';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 110; i++) {
    const x = random() * 256, phase = random() * Math.PI * 2;
    ctx.strokeStyle = i % 3 ? 'rgba(71,48,33,0.17)' : 'rgba(234,205,155,0.25)';
    ctx.lineWidth = 0.6 + random() * 2.5;
    ctx.beginPath();
    for (let y = -8; y <= 264; y += 8) {
      const px = x + Math.sin(y / 256 * Math.PI * 2 + phase) * 3.5;
      if (y === -8) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();
  }
  grain(ctx, 256, 3500, random, 0.045);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 1, 2);
}

export function createWoodTexture(anisotropy: number): THREE.CanvasTexture {
  const { canvas, ctx } = canvasTexture(256);
  const random = seededRandom(725);
  ctx.fillStyle = '#c49a65';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 100; i++) {
    const y = random() * 256, phase = random() * 6.28;
    ctx.strokeStyle = i % 4 ? 'rgba(106,71,40,0.16)' : 'rgba(248,220,174,0.22)';
    ctx.lineWidth = 0.5 + random();
    ctx.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const py = y + Math.sin(x / 256 * Math.PI * 2 + phase) * 1.8;
      if (!x) ctx.moveTo(x, py); else ctx.lineTo(x, py);
    }
    ctx.stroke();
  }
  // Subdued knots, drawn away from the borders so the texture tiles cleanly.
  for (const [x, y] of [[72, 83], [186, 193]]) {
    for (let r = 1; r < 5; r++) {
      ctx.strokeStyle = 'rgba(105,68,36,0.13)';
      ctx.beginPath(); ctx.ellipse(x, y, r * 4, r * 1.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
  grain(ctx, 256, 2400, random, 0.035);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
}

export function createFoliageTexture(anisotropy: number): THREE.CanvasTexture {
  const { canvas, ctx } = canvasTexture(256);
  const random = seededRandom(813);
  ctx.fillStyle = '#e6e9cb';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(73,94,47,0.06)' : 'rgba(255,255,224,0.13)';
    ctx.beginPath();
    ctx.ellipse(random() * 256, random() * 256, 1 + random() * 3, 1 + random() * 5, random() * 6, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, 2, 2);
}

/** Bump data must stay linear; color maps remain sRGB. */
export function createHeightTexture(color: THREE.CanvasTexture): THREE.CanvasTexture {
  const source = color.image as HTMLCanvasElement;
  const { canvas, ctx } = canvasTexture(source.width);
  ctx.drawImage(source, 0, 0);
  const pixels = ctx.getImageData(0, 0, source.width, source.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = pixels.data[i] * 0.299 + pixels.data[i + 1] * 0.587 + pixels.data[i + 2] * 0.114;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.copy(color.repeat);
  texture.anisotropy = color.anisotropy;
  return texture;
}

const facadeCache=new Map<string,THREE.CanvasTexture>();
export function createBuildingFacadeTexture(
  wallHex: string, windowHex: string, anisotropy: number, repeatX = 2, repeatY = 3,
  style: ArchitecturalStyle = 'curtain_wall',
): THREE.CanvasTexture {
  const cacheKey=[wallHex,windowHex,anisotropy,repeatX,repeatY,style].join(':');
  if(facadeCache.has(cacheKey))return facadeCache.get(cacheKey)!;
  const { canvas, ctx } = canvasTexture(512);
  const random = seededRandom(parseInt(wallHex.slice(1), 16));
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 512, 512);
  grain(ctx, 512, 18000, random, 0.035);
  if (style === 'masonry') {
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(104,76,59,0.09)';
    for (let y = 0; y < 512; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
      for (let x = (y / 32 % 2) * 48; x < 512; x += 96) ctx.strokeRect(x, y, 96, 32);
    }
  }
  const cols = style === 'industrial' ? 2 : 3;
  const cw = 512 / cols, ch = 256;
  for (let row = 0; row < 2; row++) for (let col = 0; col < cols; col++) {
    const x = col * cw + cw * 0.23, y = row * ch + 64;
    const w = cw * 0.54, h = style === 'curtain_wall' ? 142 : 116;
    ctx.fillStyle = 'rgba(70,64,57,0.22)';
    ctx.fillRect(x - 7, y - 6, w + 14, h + 17);
    ctx.fillStyle = '#e1cfb0';
    ctx.fillRect(x - 4, y - 3, w + 8, h + 9);
    ctx.fillStyle = '#425958';
    ctx.fillRect(x, y, w, h);
    const glass = ctx.createLinearGradient(x, y, x, y + h);
    glass.addColorStop(0, windowHex);
    glass.addColorStop(1, '#465b58');
    ctx.fillStyle = glass;
    ctx.fillRect(x + 4, y + 5, w - 8, h - 10);
    ctx.fillStyle = 'rgba(233,232,208,0.18)';
    ctx.fillRect(x + 4, y + 5, w - 8, 19);
    ctx.fillStyle = '#d6c5a6';
    ctx.fillRect(x - 8, y + h, w + 16, 7);
    ctx.fillStyle = 'rgba(56,62,56,0.45)';
    ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
  }
  const texture=configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy, repeatX, repeatY);facadeCache.set(cacheKey,texture);return texture;
}

const windowGlowCache=new Map<string,THREE.CanvasTexture>();
export function createWindowGlowTexture(anisotropy:number,repeatX:number,repeatY:number,style:ArchitecturalStyle):THREE.CanvasTexture {
  const key=[repeatX,repeatY,style].join(":");if(windowGlowCache.has(key))return windowGlowCache.get(key)!;
  const {canvas,ctx}=canvasTexture(512),cols=style==="industrial"?2:3,cw=512/cols;
  ctx.fillStyle="#000000";ctx.fillRect(0,0,512,512);
  for(let row=0;row<2;row++)for(let col=0;col<cols;col++){
    if((col+row*3+style.length)%3===0)continue;
    const x=col*cw+cw*.23,y=row*256+64,w=cw*.54,h=style==="curtain_wall"?142:116;
    ctx.fillStyle=["#e3b374","#c8ab80","#dec6a2"][(col+row)%3];ctx.fillRect(x+5,y+6,w-10,h-12);
    ctx.fillStyle="#000000";ctx.fillRect(x+w/2-1.5,y,3,h);
  }
  const texture=configureColorTexture(new THREE.CanvasTexture(canvas),anisotropy,repeatX,repeatY);windowGlowCache.set(key,texture);return texture;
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
  const { canvas, ctx } = canvasTexture(512);
  const random = seededRandom(239);
  ctx.fillStyle = '#a99f8b';
  ctx.fillRect(0, 0, 512, 512);
  // Running-bond stone pavers. Fine dark joints and a narrow sunlit bevel.
  for (let row = 0; row < 8; row++) {
    const offset = row % 2 ? -64 : 0;
    for (let col = 0; col < 5; col++) {
      const x = offset + col * 128, y = row * 64;
      const shade = Math.floor(193 + random() * 12);
      ctx.fillStyle = 'rgb(' + (shade + 8) + ',' + (shade + 2) + ',' + (shade - 12) + ')';
      ctx.fillRect(x + 2, y + 2, 124, 60);
      ctx.fillStyle = 'rgba(255,248,226,0.32)';
      ctx.fillRect(x + 3, y + 3, 122, 1.5);
      ctx.fillRect(x + 3, y + 3, 1.5, 57);
    }
  }
  grain(ctx, 512, 21000, random, 0.065);
  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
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
