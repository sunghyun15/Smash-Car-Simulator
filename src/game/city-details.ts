import { addStreetLandmarks } from './street-landmarks';
import { addUrbanDressing, type FixtureCollider, type RegisterFixture, type SpawnStreetProp } from './urban-dressing';
import * as THREE from 'three';
import { curbSites, distanceToStreets, LANDMARK_SITES, type CityLot } from './city-plan';
import { groundHeightAt } from './rules';

function signTexture(title:string,subtitle:string,background:string,width=768,height=384):THREE.CanvasTexture {
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const c=canvas.getContext('2d')!;
  c.fillStyle=background;c.fillRect(0,0,width,height);
  c.strokeStyle='#eeeede';c.lineWidth=7;c.strokeRect(13,13,width-26,height-26);
  c.fillStyle='#f8f5e7';c.textAlign='center';c.textBaseline='middle';
  c.font=`600 ${Math.round(height*.22)}px sans-serif`;c.fillText(title,width/2,height*.4,width*.88);
  c.font=`500 ${Math.round(height*.14)}px sans-serif`;c.fillText(subtitle,width/2,height*.72,width*.88);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;return map;
}

/** Small fixed city fixtures live at the furnishing edge, leaving a clear footway. */
export function addCityDetails(scene:THREE.Scene,lots:CityLot[],collider:FixtureCollider,register:RegisterFixture,spawn:SpawnStreetProp):{x:number;z:number;radius:number}[] {
  const reserved:{x:number;z:number;radius:number}[]=[];
  const steel=new THREE.MeshStandardMaterial({color:0x617575,roughness:.65,metalness:.35});
  const concrete=new THREE.MeshStandardMaterial({color:0xcaccc0,roughness:.9});
  const signs=new THREE.Group();signs.name='Road signs and street furniture';
  const sites=curbSites();
  const box=(parent:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  for(let i=5;i<sites.length;i+=8){
    const site=sites[i],group=new THREE.Group();
    group.position.set(site.x+site.outX*4.15,groundHeightAt(site.x,site.z)+.42,site.z+site.outZ*4.15);group.rotation.y=site.rotation+Math.PI;
    const variant=Math.floor(i/8),directional=variant%3===0;
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.055,.075,directional?4.6:2.9,8),steel);pole.position.y=(directional?4.6:2.9)/2;pole.castShadow=true;group.add(pole);
    if(directional){
      const targets=variant%2?[['CITY CENTER',0,0],['P1 PARKING',-64,-64]]:[['LAKE PARK',57,17],['SMASH FUEL',-220,57]];
      const destinations=targets.map(([name,x,z])=>{
        const dx=Number(x)-site.x,dz=Number(z)-site.z,angle=group.rotation.y;
        const right=dx*Math.cos(angle)-dz*Math.sin(angle),forward=-dx*Math.sin(angle)-dz*Math.cos(angle);
        const arrow=Math.abs(right)>Math.abs(forward)*.8?(right>0?'→':'←'):(forward>0?'↑':'↶');
        return name+'  '+arrow;
      });
      destinations.forEach((text,row)=>{
        const material=new THREE.MeshStandardMaterial({map:signTexture(text,row?'LOCAL DISTRICT':'DOWNTOWN','#3e7069'),roughness:.55});
        box(group,0,4.3-row*.85,0,4.6,.82,.12,steel);
        const face=new THREE.Mesh(new THREE.PlaneGeometry(4.5,.75),material);face.position.set(0,4.3-row*.85,.067);group.add(face);
      });
    }else{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d')!;
      c.clearRect(0,0,256,256);c.fillStyle='#d46755';c.beginPath();c.arc(128,128,123,0,Math.PI*2);c.fill();c.fillStyle='#f3efde';c.beginPath();c.arc(128,128,99,0,Math.PI*2);c.fill();
      c.fillStyle='#344953';c.font='bold 118px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(variant%2?'30':'50',128,137);
      const kind=variant%4;
      if(kind===1){
        c.fillStyle='#486f9c';c.fillRect(0,0,256,256);c.strokeStyle='#f1eedf';c.lineWidth=10;c.strokeRect(10,10,236,236);
        c.fillStyle='#f1eedf';c.font='bold 178px sans-serif';c.fillText('P',128,140);
      }else if(kind===2){
        c.clearRect(0,0,256,256);c.fillStyle='#d16c55';c.beginPath();c.moveTo(128,5);c.lineTo(251,245);c.lineTo(5,245);c.closePath();c.fill();
        c.fillStyle='#eee7c9';c.beginPath();c.moveTo(128,40);c.lineTo(221,225);c.lineTo(35,225);c.closePath();c.fill();
        c.strokeStyle='#344953';c.lineWidth=18;c.beginPath();c.moveTo(127,208);c.bezierCurveTo(177,173,76,145,127,105);c.stroke();
        c.beginPath();c.moveTo(106,112);c.lineTo(131,94);c.lineTo(145,120);c.stroke();
      }else if(kind===3){
        c.fillStyle='#507d9a';c.fillRect(0,0,256,256);c.fillStyle='#f2efdc';c.beginPath();c.moveTo(128,22);c.lineTo(235,224);c.lineTo(21,224);c.closePath();c.fill();
        c.fillStyle='#344953';c.beginPath();c.arc(128,83,15,0,6.29);c.fill();c.strokeStyle='#344953';c.lineWidth=12;
        c.beginPath();c.moveTo(127,104);c.lineTo(118,147);c.lineTo(94,186);c.moveTo(118,147);c.lineTo(158,185);c.moveTo(127,115);c.lineTo(151,141);c.moveTo(124,116);c.lineTo(98,140);c.stroke();
      }
      const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
      let geometry:THREE.BufferGeometry;
      if(kind===2){const shape=new THREE.Shape();shape.moveTo(0,.62);shape.lineTo(-.61,-.57);shape.lineTo(.61,-.57);shape.closePath();geometry=new THREE.ShapeGeometry(shape);}
      else geometry=kind===0?new THREE.CircleGeometry(.62,32):new THREE.PlaneGeometry(1.24,1.24);
      const face=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({map,roughness:.65}));face.position.set(0,2.6,.055);group.add(face);
      const back=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0x617575,roughness:.7,side:THREE.BackSide}));back.position.set(0,2.6,.02);group.add(back);
    }
    reserved.push({x:group.position.x,z:group.position.z,radius:directional?4.2:2.3});
    // Low curb bollards, separated from the pole and outside the walking line.
    if(variant%3===0)for(const z of [-2.4,2.4])box(group,0,.35,z,.13,.7,.13,steel);
    register('sign',group,85);
  }
  // Bus shelters are set behind the footway instead of occupying its center.
  let shelterCount=0;const shelterCenters:{x:number;z:number}[]=[];
  for(const site of sites){
    if(shelterCount>=5)break;
    const centerX=site.x+site.outX*7.0,centerZ=site.z+site.outZ*7.0,rotation=Math.atan2(-site.outX,-site.outZ);
    const hw=Math.abs(Math.cos(rotation))*3.51+Math.abs(Math.sin(rotation))*1.43,hd=Math.abs(Math.sin(rotation))*3.51+Math.abs(Math.cos(rotation))*1.43;
    if(lots.some(lot=>Math.abs(centerX-lot.x)<lot.w/2+hw+.4&&Math.abs(centerZ-lot.z)<lot.d/2+hd+.4))continue;
    if(LANDMARK_SITES.some(site=>Math.abs(centerX-site.x)<site.w/2+hw&&Math.abs(centerZ-site.z)<site.d/2+hd))continue;
    if(shelterCenters.some(p=>Math.hypot(centerX-p.x,centerZ-p.z)<90))continue;
    shelterCount++;
    const group=new THREE.Group();group.position.set(site.x+site.outX*7.0,groundHeightAt(site.x,site.z),site.z+site.outZ*7.0);group.rotation.y=rotation;group.scale.setScalar(1.3);
    for(const x of [-2.4,2.4])for(const z of [-.7,.7])box(group,x,1.35,z,.09,2.7,.09,steel);
    box(group,0,2.75,0,5.4,.14,2.2,steel);
    const glass=new THREE.MeshPhysicalMaterial({color:0x9dbbbe,roughness:.25,transparent:true,opacity:.32,depthWrite:false});
    box(group,0,1.4,-.8,5,2.6,.05,glass);
    box(group,0,.55,-.2,3.9,.12,.55,concrete);
    for(const x of [-1.5,1.5])box(group,x,.25,-.2,.13,.5,.4,steel);
    const face=new THREE.Mesh(new THREE.PlaneGeometry(1.1,1.75),new THREE.MeshStandardMaterial({map:signTexture('BUS','CITY LOOP','#587681',256,512),roughness:.7}));face.position.set(2.35,1.5,.05);group.add(face);
    register('busStop',group,240);shelterCenters.push({x:centerX,z:centerZ});reserved.push({x:centerX,z:centerZ,radius:5});
  }
  scene.add(signs);

  const displays=new THREE.Group();displays.name='Facade-mounted city displays';
  for(let i=1;i<lots.length;i+=7){
    const lot=lots[i];if(lot.h<16)continue;
    const sides=[{x:0,z:1,d:lot.d/2,angle:0,w:lot.w},{x:0,z:-1,d:lot.d/2,angle:Math.PI,w:lot.w},{x:1,z:0,d:lot.w/2,angle:Math.PI/2,w:lot.d},{x:-1,z:0,d:lot.w/2,angle:-Math.PI/2,w:lot.d}];
    sides.sort((a,b)=>distanceToStreets(lot.x+a.x*(a.d+3),lot.z+a.z*(a.d+3))-distanceToStreets(lot.x+b.x*(b.d+3),lot.z+b.z*(b.d+3)));
    const side=sides[0],group=new THREE.Group(),w=Math.min(side.w*.76,18),h=Math.min(w*.52,8.5);
    group.position.set(lot.x+side.x*(side.d+.4),groundHeightAt(lot.x,lot.z)+Math.min(lot.h-h/2-1,Math.max(8,lot.h*.48)),lot.z+side.z*(side.d+.4));group.rotation.y=side.angle;
    box(group,0,0,0,w+.5,h+.5,.48,steel);
    const map=signTexture(i%2?'CAR SIMULATOR':'INJE UNIVERSITY',i%2?'EXPLORE THE CITY  ↗':'DRIVE · DISCOVER · CREATE',i%2?'#527d87':'#8d6669',1024,512);
    const material=new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.08,roughness:1});material.userData.nightLight=true;material.userData.noPointLight=true;material.userData.displayLight=true;
    const screen=new THREE.Mesh(new THREE.PlaneGeometry(w,h),material);screen.position.z=.25;group.add(screen);
    for(const x of [-w*.35,w*.35])box(group,x,-h*.35,-.27,.2,h*.6,.3,steel);
    displays.add(group);
  }
  scene.add(displays);
  addUrbanDressing(scene,lots,register,spawn);
  reserved.push(...addStreetLandmarks(scene,register,4));
  return reserved;
}
