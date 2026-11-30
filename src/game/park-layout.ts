export const LAKE = { x: 184, z: 60, rx: 58, rz: 19 };
export function lakeEdge(angle: number): [number, number] {
  const r = 1 + .17 * Math.sin(angle * 3) + .065 * Math.cos(angle * 5);
  return [LAKE.x + Math.cos(angle) * LAKE.rx * r, LAKE.z + Math.sin(angle) * LAKE.rz * r];
}
export function lakeRadius(x: number, z: number): number {
  const dx = (x - LAKE.x) / LAKE.rx, dz = (z - LAKE.z) / LAKE.rz;
  const a = Math.atan2(dz, dx);
  return Math.hypot(dx, dz) / (1 + .17 * Math.sin(a * 3) + .065 * Math.cos(a * 5));
}

const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export const LAKE_WATER_Y=-.72;
export function lakeTerrainHeight(x:number,z:number):number {
  const r=lakeRadius(x,z);
  if(r<=1)return -.9-3*(1-smooth(.2,1,r));
  if(r<1.1)return -.9+1.3*smooth(1,1.1,r);
  return .4*(1-smooth(1.1,1.28,r));
}
