import * as THREE from 'three';

export interface Street { id: string; width: number; points: [number, number][]; closed?: boolean; parking?: boolean }
export interface StreetSample { x: number; z: number; tx: number; tz: number; distance: number }
export const STREETS: Street[] = [
  { id: 'central', width: 12, parking: true, points: [[-620,-50],[-470,18],[-320,0],[-120,0],[0,0],[120,0],[320,0],[460,-24],[620,72]] },
  { id: 'north-south', width: 12, parking: true, points: [[0,-160],[0,-70],[0,0],[0,112],[0,122]] },
  { id: 'downtown', width: 10, parking: true, closed: true, points: [[-120,-102],[-104,-120],[-20,-120],[120,-120],[265,-120],[307,-78],[307,24],[307,88],[286,112],[160,112],[0,112],[-104,112],[-120,94],[-120,0]] },
  { id: 'civic-block-street', width: 10, parking: true, points: [[120,0],[120,-60],[120,-120]] },
  { id: 'west-old-town', width: 10, parking: true, closed: true, points: [[-320,0],[-346,-78],[-320,-140],[-274,-225],[-382,-310],[-488,-260],[-536,-116],[-490,20],[-406,78]] },
  { id: 'east-garden', width: 10, parking: true, closed: true, points: [[320,0],[358,-92],[424,-144],[505,-92],[550,22],[477,78],[365,67]] },
  { id: 'west-block-street', width: 9, parking: true, points: [[-346,-78],[-422,-91],[-536,-116]] },
  { id: 'west-market-street', width: 9, parking: true, points: [[-274,-225],[-372,-218],[-488,-260]] },
  { id: 'east-block-street', width: 9, parking: true, points: [[358,-92],[430,-57],[550,22]] },
  { id: 'east-market-street', width: 9, parking: true, points: [[477,78],[442,15],[424,-144]] },
  { id: 'uptown-west', width: 10, parking: true, points: [[0,-160],[-58,-225],[-159,-270],[-274,-225]] },
  { id: 'uptown-east', width: 10, parking: true, points: [[0,-160],[74,-194],[186,-175],[281,-253],[424,-144]] },
  { id: 'uptown-block-street', width: 9, parking: true, points: [[-58,-225],[50,-290],[170,-312],[281,-253]] },
  { id: 'harbor-crossroad', width: 10, parking: true, points: [[-245,366],[-120,370],[0,378],[160,390],[299,395]] },
  { id: 'harbor-main-street', width: 12, parking: true, points: [[0,282],[0,350],[18,425],[46,514]] },
  { id: 'harbor-west-street', width: 9, parking: true, points: [[-157,310],[-130,371],[-116,461]] },
  { id: 'harbor-east-street', width: 10, parking: true, points: [[203,326],[175,391],[215,476]] },
  { id: 'harbor-island', width: 12, parking: true, closed: true, points: [[0,282],[89,302],[203,326],[299,395],[215,476],[46,514],[-116,461],[-245,366],[-157,310]] },
];

export const HARBOR_BEACHES=[
  {id:'west-beach',x:-192,z:290,w:304,d:56},
  {id:'east-beach',x:192,z:290,w:304,d:56},
];
export function isHarborBeach(x:number,z:number,padding=0):boolean {
  return HARBOR_BEACHES.some(beach=>Math.abs(x-beach.x)<beach.w/2+padding&&Math.abs(z-beach.z)<beach.d/2+padding);
}
export const LANDMARK_SITES = [
  ...HARBOR_BEACHES,
  { id: 'mart', x: 64, z: -65, w: 76, d: 72 },
  { id: 'parking', x: -64, z: -64, w: 94, d: 90 },
  { id: 'plaza', x: -220, z: -60, w: 116, d: 90 },
  { id: 'civic-center', x: 220, z: -60, w: 112, d: 86 },
  { id: 'lake-park', x: 155, z: 60, w: 270, d: 82 },
  { id: 'fuel', x: -220, z: 57, w: 100, d: 70 },
  { id: 'harbor-square', x: -52, z: 333, w: 42, d: 32 },
  { id: 'harbor-loading', x: 65, z: 285, w: 30, d: 24 },
  { id: 'stunts', x: -63, z: 58, w: 86, d: 80 },
  { id: 'bowling-yard', x: -139, z: 58, w: 48, d: 72 },
];

export function sampleStreet(street: Street, spacing = 3): StreetSample[] {
  const curve = new THREE.CatmullRomCurve3(street.points.map(([x,z]) => new THREE.Vector3(x,0,z)), !!street.closed, 'centripetal');
  const length = curve.getLength(), steps = Math.max(8, Math.ceil(length / spacing));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const p = curve.getPointAt(i / steps), t = curve.getTangentAt(i / steps);
    return { x: p.x, z: p.z, tx: t.x, tz: t.z, distance: length * i / steps };
  });
}

const sampled = STREETS.map(street => ({ street, samples: sampleStreet(street) }));

const STREET_CELL=24,streetIndex=new Map<string,{x:number;z:number;tx:number;tz:number;nextX:number;nextZ:number;half:number;id:string}[]>();
let widestStreet=0;
for(const {street,samples} of sampled){const half=street.width/2+(street.parking?2.8:0);widestStreet=Math.max(widestStreet,half);for(const [i,p] of samples.entries()){const next=samples[Math.min(i+1,samples.length-1)],key=Math.floor(p.x/STREET_CELL)+':'+Math.floor(p.z/STREET_CELL),list=streetIndex.get(key)??[];list.push({x:p.x,z:p.z,tx:p.tx,tz:p.tz,nextX:next.x,nextZ:next.z,half,id:street.id});streetIndex.set(key,list);}}
export function localStreetClearance(x:number,z:number,ignore='',range=5):number {
  const cx=Math.floor(x/STREET_CELL),cz=Math.floor(z/STREET_CELL),radius=Math.ceil((range+widestStreet+3)/STREET_CELL);let nearest=range;
  for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++)for(const p of streetIndex.get((cx+dx)+':'+(cz+dz))??[]){
    if(p.id===ignore)continue;const sx=p.nextX-p.x,sz=p.nextZ-p.z,length=sx*sx+sz*sz,t=length>0?Math.max(0,Math.min(1,((x-p.x)*sx+(z-p.z)*sz)/length)):0;
    nearest=Math.min(nearest,Math.hypot(x-p.x-sx*t,z-p.z-sz*t)-p.half);
  }
  return nearest;
}
export function footwayStreetAt(x:number,z:number):string|undefined {
  const cx=Math.floor(x/STREET_CELL),cz=Math.floor(z/STREET_CELL);let best:string|undefined,nearest=Infinity;
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)for(const p of streetIndex.get((cx+dx)+':'+(cz+dz))??[]){
    const px=x-p.x,pz=z-p.z,along=Math.abs(px*p.tx+pz*p.tz),across=Math.abs(-px*p.tz+pz*p.tx);
    if(along<2.4&&across>=p.half+.01&&across<=p.half+3.25&&along<nearest){best=p.id;nearest=along;}
  }
  return best;
}
/** Exact local threshold query; terrain ribbons must not scan every road point per vertex. */
export function streetWithinClearance(x:number,z:number,ignore:string,clearance:number):boolean {
 const cellX=Math.floor(x/STREET_CELL),cellZ=Math.floor(z/STREET_CELL),radius=Math.ceil((clearance+widestStreet)/STREET_CELL);
 for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++)for(const p of streetIndex.get((cellX+dx)+':'+(cellZ+dz))??[]){if(p.id===ignore)continue;const r=clearance+p.half;if((p.x-x)**2+(p.z-z)**2<r*r)return true;}
 return false;
}

export function distanceToStreets(x: number, z: number, ignore = ''): number {
  let distance = Infinity;
  for (const road of sampled) if (road.street.id !== ignore) for (const p of road.samples) {
    distance = Math.min(distance, Math.hypot(x-p.x,z-p.z) - road.street.width / 2 - (road.street.parking ? 2.8 : 0));
  }
  return distance;
}

export function insideLandmark(x: number, z: number, radius = 0): boolean {
  return LANDMARK_SITES.some(site => Math.abs(x-site.x)<site.w/2+radius && Math.abs(z-site.z)<site.d/2+radius);
}

export type CityDistrict = 'city-center'|'residential'|'harbor-center'|'harbor-residential'|'mixed';
export type SkylineStyle = 'stepped'|'slender'|'lantern';
export interface CityLot { district?:CityDistrict; skyline?:SkylineStyle; id: string; x: number; z: number; w: number; d: number; h: number; bodyColor: number; accentColor: number; style: 'curtain_wall'|'masonry'|'residential'|'art_deco'|'industrial'; hasAwning?: boolean; setbackTier?: boolean }
export function lotStreetClearance(x:number,z:number,w:number,d:number):number {
  let clearance=Infinity;
  for(const {street,samples} of sampled)for(const p of samples){
    const dx=Math.max(0,Math.abs(p.x-x)-w/2),dz=Math.max(0,Math.abs(p.z-z)-d/2);
    clearance=Math.min(clearance,Math.hypot(dx,dz)-street.width/2-(street.parking?2.8:0));
  }
  return clearance;
}
export function districtAt(x:number,z:number):CityDistrict {
  if(z>286)return x < -115?'harbor-residential':'harbor-center';
  if(x < -275 || (x < -150 && z < -215) || (x > 375 && z < 0))return 'residential';
  if(x > -155 && x < 320 && z > -235)return 'city-center';
  return 'mixed';
}

export function planCityLots(): CityLot[] {
  const lots:CityLot[]=[],palettes=[0xc9d2c6,0xd4b69d,0x9db5ac,0xc69c91,0xa2b6c8,0xd3bf94,0xb3aa9b];
  const add=(x:number,z:number,w:number,d:number,index:number,residential=false)=>{
    if(Math.abs(x)>565||z>535||z<-340||(z>116&&z<286))return;
    if(LANDMARK_SITES.some(site=>Math.abs(x-site.x)<(w+site.w)/2+4&&Math.abs(z-site.z)<(d+site.d)/2+4))return;
    if(lots.some(lot=>Math.abs(x-lot.x)<(w+lot.w)/2+4&&Math.abs(z-lot.z)<(d+lot.d)/2+4))return;
    if(lotStreetClearance(x,z,w,d)<5.1)return;
    const district=districtAt(x,z),housing=district==='residential'||district==='harbor-residential'||(residential&&district==='mixed');
    const center=district==='city-center'||district==='harbor-center';
    lots.push({id:'district-'+lots.length,district,x,z,w,d,h:housing?9+index%3*1.8:center?18+index%5*4:12+index%5*3,
      bodyColor:palettes[index%palettes.length],accentColor:[0x638d91,0xb17a63,0x79886d,0x9f7773][index%4],
      style:housing?'residential':index%5===0?'curtain_wall':index%3===0?'masonry':'art_deco',
      hasAwning:!housing&&index%3!==0,setbackTier:!housing&&index%9===0});
  };
  for(let roadIndex=0;roadIndex<sampled.length;roadIndex++){
    const {street,samples}=sampled[roadIndex];
    for(let i=7;i<samples.length-6;i+=8)for(const side of [-1,1]){
      const p=samples[i],index=roadIndex*17+i,residential=street.id.startsWith('west-')||street.id==='uptown-west'||street.id==='harbor-west-street';
      const w=residential?15+index%4*2:20+index%5*3,d=residential?14+index%3*2:18+index%4*3;
      const support=Math.abs(p.tz)*w/2+Math.abs(p.tx)*d/2;
      const setback=street.width/2+(street.parking?2.8:0)+support+7;
      add(p.x-p.tz*setback*side,p.z+p.tx*setback*side,w,d,index,residential);
    }
  }
  // Narrow infill plots occupy the rear of real blocks; access alleys remain between them.
  const infill:{x:number;z:number;index:number}[]=[];
  for(let x=-540;x<=540;x+=27)for(let z=-510;z<=540;z+=27){const index=Math.abs(Math.round(x*3+z*7));infill.push({x:x+Math.sin(index)*3,z:z+Math.cos(index)*3,index});}
  infill.sort((a,b)=>Math.min(Math.hypot(a.x,a.z*.85),Math.hypot(a.x,a.z-400)*1.05)-Math.min(Math.hypot(b.x,b.z*.85),Math.hypot(b.x,b.z-400)*1.05));
  for(const {x,z,index} of infill){
    if(lots.length>=255)break;
    if(distanceToStreets(x,z)>95)continue;
    add(x,z,15+index%3*3,14+index%4*2,index,true);
  }
  // Reuse valid city plots so towers keep the same road and landmark clearances.
  const anchors:{x:number;z:number;h:number;skyline:SkylineStyle}[]=[
    {x:60,z:-150,h:116,skyline:'stepped'},
    {x:210,z:-160,h:88,skyline:'slender'},
    {x:-70,z:-210,h:98,skyline:'lantern'},
    {x:-85,z:410,h:94,skyline:'stepped'},
    {x:85,z:340,h:108,skyline:'lantern'},
    {x:110,z:465,h:82,skyline:'slender'},
  ];
  const chosen:CityLot[]=[];
  for(const anchor of anchors){
    const lot=lots.filter(lot=>lot.w>=20&&lot.d>=18&&(lot.z>286)===(anchor.z>286)&&!chosen.includes(lot)&&chosen.every(other=>Math.hypot(other.x-lot.x,other.z-lot.z)>75))
      .sort((a,b)=>Math.hypot(a.x-anchor.x,a.z-anchor.z)-Math.hypot(b.x-anchor.x,b.z-anchor.z))[0];
    if(!lot)continue;
    Object.assign(lot,{h:anchor.h,skyline:anchor.skyline,style:'curtain_wall',district:anchor.z>286?'harbor-center':'city-center',hasAwning:false,setbackTier:false});
    chosen.push(lot);
  }
  return lots;
}

export interface CurbSite { x:number; z:number; rotation:number; street:string; distance:number; outX:number; outZ:number; }
export function curbSites(spacing=32): CurbSite[] {
  const sites:CurbSite[]=[];
  for(const {street,samples} of sampled) {
    if(!street.parking)continue;
    let previous=-100;
    for(let i=11;i<samples.length-5;i+=11) {
      const p=samples[i]; if(p.distance-previous<spacing)continue;
      if(distanceToStreets(p.x,p.z,street.id)<street.width/2+12)continue;
      previous=p.distance;
      for(const side of [-1,1]) {
        const offset=street.width/2+1.4,x=p.x-p.tz*offset*side,z=p.z+p.tx*offset*side;
        const nearest=Math.min(...samples.map(sample=>Math.hypot(x-sample.x,z-sample.z)));
        if(nearest<street.width/2+1.05)continue;
        if(insideLandmark(x,z,1.7))continue;
        if([[-64,-17],[64,-17],[-220,-17],[220,-17],[-250,17],[-190,17]].some(([gx,gz])=>Math.abs(x-gx)<11&&Math.abs(z-gz)<7))continue;
        sites.push({x,z,rotation:Math.atan2(p.tx,p.tz)+(side>0?Math.PI:0),street:street.id,distance:p.distance,outX:-p.tz*side,outZ:p.tx*side});
      }
    }
  }
  return sites;
}

export function cityTrafficLoops(): [number,number][][] {
  const loopIds=['downtown','west-old-town','east-garden','harbor-island'];
  const loops=loopIds.map(id=>{
    const road=sampled.find(entry=>entry.street.id===id)!;
    return road.samples.filter((_,i)=>i%4===0).map(p=>[p.x+p.tz*3.6,p.z-p.tx*3.6] as [number,number]);
  });
  const reverse=sampled.find(entry=>entry.street.id==='downtown')!.samples.filter((_,i)=>i%4===0).reverse().map(p=>[p.x-p.tz*3.6,p.z+p.tx*3.6] as [number,number]);
  const harbor=loops[3],entry=harbor.findIndex(p=>p[0]>20&&p[1]<310);let exit=harbor.length-1;
  while(exit>entry&&!(harbor[exit][0]<-20&&harbor[exit][1]<310))exit--;
  const downtown=loops[0],leave= downtown.findIndex(p=>p[0]<-20&&p[1]>108),join=downtown.findIndex(p=>p[0]>0&&p[0]<30&&p[1]>108);
  // A full city block connects the bridge lanes; no tight U-turn at the route seam.
  loops.push(reverse,[[4.8,133],[4.8,170],[4.8,230],[4.8,266],[6,272],[10,277],...harbor.slice(entry,exit+1),[-11,277],[-6,272],[-4.8,266],[-4.8,230],[-4.8,170],[-4.8,133],[-6,123],[-15,116],...downtown.slice(leave),...downtown.slice(0,join+1),[15,116],[6,123]]);
  return loops;
}
