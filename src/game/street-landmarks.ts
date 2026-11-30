import * as THREE from 'three';
import {STREETS,sampleStreet,distanceToStreets} from './city-plan';
import {groundHeightAt} from './rules';
import {createSignTexture} from './textures';
import type {RegisterFixture} from './urban-dressing';

const logoUrl=new URL('../assets/branding/inje-symbol.png',import.meta.url).href;

export function addStreetLandmarks(scene:THREE.Scene,register:RegisterFixture,anisotropy:number):{x:number;z:number;radius:number}[]{
  const reserved:{x:number;z:number;radius:number}[]=[],steel=new THREE.MeshStandardMaterial({color:0x566b66,roughness:1}),frame=new THREE.MeshStandardMaterial({color:0x9db4a4,roughness:1});
  const box=(g:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,material:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);return mesh;};
  for(const [id,wanted] of [['central',380],['central',900],['harbor-crossroad',300]] as const){
    const street=STREETS.find(road=>road.id===id)!,samples=sampleStreet(street,3);
    const candidates=samples.filter(p=>distanceToStreets(p.x,p.z,street.id)>16),p=candidates.sort((a,b)=>Math.abs(a.distance-wanted)-Math.abs(b.distance-wanted))[0];if(!p)continue;
    const g=new THREE.Group(),width=street.width/2+2.8+3.8;g.position.set(p.x,groundHeightAt(p.x,p.z),p.z);g.rotation.y=Math.atan2(p.tx,p.tz);
    for(const side of [-1,1]){
      box(g,side*width,3.75,0,.38,7.5,.38,steel);
      reserved.push({x:p.x-p.tz*side*width,z:p.z+p.tx*side*width,radius:3.7});
    }
    box(g,0,7.35,0,width*2+.4,.34,.5,steel);
    for(const side of [-1,1]){
      box(g,side*street.width*.24,6.32,0,street.width*.46,1.65,.23,frame);
      const map=createSignTexture(id==='harbor-crossroad'?'HARBOR / BEACH':'CITY / INJE PARK','#3e6c60','#f2e5c3','#a7bfa3',anisotropy);
      const material=new THREE.MeshStandardMaterial({map,roughness:1});
      for(const face of [-1,1]){const panel=new THREE.Mesh(new THREE.PlaneGeometry(street.width*.445,1.52),material);panel.position.set(side*street.width*.24,6.32,face*.13);panel.rotation.y=face>0?0:Math.PI;g.add(panel);}
    }
    register('billboard',g,240);
  }
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=anisotropy;
  const image=new Image();
  const draw=()=>{
    const c=canvas.getContext('2d')!;c.fillStyle='#f3f0e5';c.fillRect(0,0,1024,512);c.strokeStyle='#357f9a';c.lineWidth=10;c.strokeRect(22,22,980,468);
    if(image.complete&&image.naturalWidth)c.drawImage(image,70,84,344,344);
    c.fillStyle='#245f88';c.textBaseline='middle';c.font='bold 75px sans-serif';c.fillText('인제대학교',444,219,530);c.font='bold 34px sans-serif';c.fillText('INJE UNIVERSITY',452,311,490);
    texture.needsUpdate=true;
  };
  image.onload=()=>{draw();if(import.meta.env.DEV)document.body.dataset.injeLogo='ready';};image.src=logoUrl;draw();
  const screen=new THREE.MeshStandardMaterial({map:texture,emissiveMap:texture,emissive:0xffffff,emissiveIntensity:.08,roughness:1});screen.userData.nightLight=true;screen.userData.noPointLight=true;screen.userData.displayLight=true;
  for(const [x,z,rotation] of [[35,17.5,Math.PI],[-52,347,0]]){
    const g=new THREE.Group();g.name='INJE UNIVERSITY logo display';g.position.set(x,groundHeightAt(x,z),z);g.rotation.y=rotation;
    for(const side of [-1,1])box(g,side*3.45,.7,0,.24,1.4,.35,steel);
    box(g,0,3.1,0,10.4,5.3,.4,frame);
    const face=new THREE.Mesh(new THREE.PlaneGeometry(10,5),screen);face.position.set(0,3.1,.215);g.add(face);
    register('billboard',g,220);reserved.push({x,z,radius:6.5});
  }
  void scene;return reserved;
}
