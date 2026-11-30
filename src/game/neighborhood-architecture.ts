import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { softBox, masonryColor } from './environment-art';
import { streetFacade, type FixtureCollider } from './urban-dressing';
import type { CityLot } from './city-plan';
import { createBuildingFacadeTexture, createWindowGlowTexture } from './textures';
import { applyBrunoSimonLighting, type SharedShaderUniforms } from './shaders';
import { addSolidRoofColor } from './architecture-material';

interface ArchitectureOptions {
  lot:CityLot;
  baseY:number;
  shared:SharedShaderUniforms;
  anisotropy:number;
  collider:FixtureCollider;
  register:(mesh:THREE.Mesh,material:THREE.MeshStandardMaterial)=>void;
}

/** Local geometry stays inside its planned plot; the entrance faces the nearest street. */
export function buildNeighborhoodArchitecture(options:ArchitectureOptions) {
  const {lot,baseY,shared,anisotropy,collider,register}=options;
  const group=new THREE.Group();group.name=lot.skyline?'Skyline '+lot.skyline:'Neighborhood house';
  group.position.set(lot.x,baseY,lot.z);
  const face=streetFacade(lot),angle=lot.skyline?0:face.rotation;
  group.rotation.y=angle;
  const materials:THREE.MeshStandardMaterial[]=[],structures:{mesh:THREE.Mesh;material:THREE.MeshStandardMaterial}[]=[];
  const details=new THREE.Group();details.name='Architecture details';details.userData.lodDistance=lot.skyline?220:95;group.add(details);
  const index=Number(lot.id.split('-').pop())||0;
  function mat(color:number,roughness=.84,metalness=.03) {
    const material=applyBrunoSimonLighting(new THREE.MeshStandardMaterial({color,roughness,metalness}),shared);
    materials.push(material);return material;
  }
  const wall=mat(masonryColor(lot.bodyColor).getHex()),trim=mat(0xd8cbb3),dark=mat(0x53665f),stone=mat(0xbdb39c);
  function solid(x:number,y:number,z:number,w:number,h:number,d:number,rotation=0) {
    const c=Math.cos(angle),s=Math.sin(angle);
    collider(lot.x+x*c+z*s,baseY+y,lot.z-x*s+z*c,w/2,h/2,d/2,angle+rotation);
  }
  function box(parent:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,material:THREE.MeshStandardMaterial,structural=false) {
    const mesh=new THREE.Mesh(softBox(w,h,d,.055),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;
    parent.add(mesh);if(structural)structures.push({mesh,material});return mesh;
  }
  function instances(transforms:THREE.Matrix4[],material:THREE.MeshStandardMaterial) {
    if(!transforms.length)return;
    const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),material,transforms.length);
    transforms.forEach((transform,i)=>mesh.setMatrixAt(i,transform));mesh.castShadow=false;mesh.receiveShadow=true;mesh.computeBoundingSphere();details.add(mesh);
  }
  if(!lot.skyline){
    const w=Math.min(face.width*.76,17),d=Math.min(face.half*1.36,14),h=lot.h*.7,rise=lot.h-h;
    const roof=mat([0x8a6257,0x637e7b,0x7d7187,0xa5795b][index%4]);
    roof.userData.fractureRole='roof';
    const lawn=mat(0x8c9c76),door=mat(lot.accentColor),glass=mat(0x667f84,.4,.1);
    glass.emissive.setHex(0xf4c790);glass.emissiveIntensity=.45;
    glass.userData.nightLight=true;glass.userData.windowLight=true;glass.userData.noPointLight=true;
    box(details,0,-.025,0,face.width-.5,.12,face.half*2-.5,lawn);
    box(group,0,(h-.5)/2,0,w,h+.5,d,wall,true);
    box(details,0,.2,0,w+.35,.4,d+.35,stone);
    // A real gable and two sloping roof planes, rather than a flat retail roof.
    const triangle=new THREE.Shape();triangle.moveTo(-w/2,0);triangle.lineTo(w/2,0);triangle.lineTo(0,rise);triangle.closePath();
    const gable=new THREE.Mesh(new THREE.ExtrudeGeometry(triangle,{depth:d,bevelEnabled:false}),wall);
    gable.position.set(0,h,-d/2);gable.castShadow=gable.receiveShadow=true;group.add(gable);structures.push({mesh:gable,material:wall});
    const roofRun=w/2+.65,roofRise=rise*(roofRun/(w/2)),slope=Math.atan2(roofRise,roofRun);
    for(const side of [-1,1]){
      const plane=box(group,side*roofRun/2,h+rise-roofRise/2,0,Math.hypot(roofRun,roofRise)+.2,.24,d+1.15,roof,true);
      plane.rotation.z=-side*slope;
    }
    box(details,w*.27,h+rise*.62,-d*.22,.85,rise+1,.9,stone);
    box(details,w*.27,h+rise*1.12+.55,-d*.22,1.12,.22,1.15,dark);
    // Porch, canopy and an open gate align with the front door.
    const porchZ=d/2+1.1,porchW=Math.min(4.8,w*.47);
    box(details,0,.25,porchZ,porchW,.5,2.2,stone);solid(0,.25,porchZ,porchW,.5,2.2);
    box(details,0,.1,d/2+2.45,porchW+.5,.2,.55,stone);
    box(details,0,1.55,d/2+.12,1.6,2.7,.24,door);
    const canopy=box(details,0,3.4,porchZ,porchW+.5,.2,2.5,roof);canopy.rotation.x=.08;
    for(const side of [-1,1])box(details,side*(porchW/2-.2),1.75,d/2+1.9,.15,3.1,.15,trim);
    const pathLength=Math.max(.2,face.half-d/2-2.7);
    box(details,0,.06,d/2+2.7+pathLength/2,1.8,.12,pathLength,stone);
    const frames:THREE.Matrix4[]=[],panes:THREE.Matrix4[]=[],dummy=new THREE.Object3D();
    function window(x:number,y:number,z:number,rotation:number,width=1.7){
      const c=Math.cos(rotation),s=Math.sin(rotation);
      for(const [list,w,h,depth,offset] of [[frames,width+.25,1.9,.18,0],[panes,width,1.62,.09,.115]] as const){
        dummy.position.set(x+s*offset,y,z+c*offset);dummy.rotation.set(0,rotation,0);dummy.scale.set(w,h,depth);dummy.updateMatrix();list.push(dummy.matrix.clone());
      }
      for(const [px,py,pw,ph] of [[0,0,.065,1.65],[0,.05,width,.065]]){
        dummy.position.set(x+px*c+s*.18,y+py,z-px*s+c*.18);dummy.rotation.set(0,rotation,0);dummy.scale.set(pw,ph,.055);dummy.updateMatrix();frames.push(dummy.matrix.clone());
      }
    }
    const floors=lot.h>=10?2:1;
    for(let floor=0;floor<floors;floor++){
      const y=2.1+floor*3.1;
      for(const side of [-1,1]){
        window(side*w*.29,y,d/2+.06,0);
        window(side*w*.29,y,-d/2-.06,Math.PI);
        window(side*(w/2+.06),y,-d*.2,side*Math.PI/2);
      }
    }
    instances(frames,trim);instances(panes,glass);
    if(floors===2)box(details,0,3.8,d/2+.13,w+.12,.16,.18,trim);
    // Some houses have enclosed yards; every fence leaves a front gate open.
    if(index%3===0){
      const fw=face.width/2-.5,fd=face.half-.5;
      const fence=(x:number,z:number,length:number,rotation:number)=>{
        const rail=box(details,x,.78,z,length,.5,.14,dark);rail.rotation.y=rotation;
        solid(x,.65,z,length,1.3,.16,rotation);
        for(const side of [-1,1])box(details,x+side*(length/2-.08)*Math.cos(rotation),.65,z-side*(length/2-.08)*Math.sin(rotation),.16,1.3,.16,trim);
      };
      fence(-fw,0,fd*2,Math.PI/2);fence(fw,0,fd*2,Math.PI/2);fence(0,-fd,fw*2,0);
      for(const side of [-1,1])fence(side*(fw+1.3)/2,fd,fw-1.3,0);
    }
    solid(0,h/2,0,w,h,d);
  }else{
    const podium=8.5,style=lot.skyline;
    const stages=style==='stepped'?
      [{bottom:0,top:podium,w:lot.w,d:lot.d},{bottom:podium,top:lot.h*.72,w:lot.w*.76,d:lot.d*.76},{bottom:lot.h*.72,top:lot.h,w:lot.w*.55,d:lot.d*.57}]:
      [{bottom:0,top:podium,w:lot.w,d:lot.d},{bottom:podium,top:lot.h-6,w:lot.w*(style==='slender'?.66:.8),d:lot.d*.73},{bottom:lot.h-6,top:lot.h,w:lot.w*.57,d:lot.d*.59}];
    for(const [i,stage] of stages.entries()){
      const h=stage.top-stage.bottom,columns=Math.max(1,Math.round(stage.w/9)),rows=Math.max(1,Math.round(h/7));
      const facade=mat(i===0?0xd3c7ae:[0x9cb9bc,0xb5b5be,0xa4b8aa][index%3],.57,.12);
      facade.map=createBuildingFacadeTexture('#d9d3c7','#7f9fa8',anisotropy,columns,rows,'curtain_wall');
      facade.emissiveMap=createWindowGlowTexture(anisotropy,columns,rows,'curtain_wall');facade.emissive.setHex(0xffd6a3);
      facade.userData.nightLight=true;facade.userData.noPointLight=true;facade.userData.windowLight=true;
      addSolidRoofColor(facade,0x81958d);
      box(group,0,(stage.bottom+stage.top)/2,0,stage.w,h,stage.d,facade,true);
      solid(0,(stage.bottom+stage.top)/2,0,stage.w,h,stage.d);
      box(group,0,stage.top+.12,0,stage.w+.35,.32,stage.d+.35,trim,true);
      if(i===1){
        for(const sx of [-1,1])for(const sz of [-1,1])box(group,sx*(stage.w/2-.15),(stage.bottom+stage.top)/2,sz*(stage.d/2-.15),.44,h,.44,dark,true);
        for(let y=stage.bottom+9;y<stage.top-1;y+=9)box(details,0,y,0,stage.w+.15,.19,stage.d+.15,trim);
      }
    }
    const lobby=mat(0x678b92,.32,.2);
    for(const side of [-1,1]){
      box(details,0,2.5,side*(lot.d/2+.07),lot.w*.52,4.5,.12,lobby);
      box(details,0,5,side*(lot.d/2+.8),lot.w*.64,.26,1.9,dark);
    }
    box(details,-lot.w*.12,lot.h+.9,0,lot.w*.26,1.6,lot.d*.24,dark);
    if(style!=='slender'){
      const mast=new THREE.Mesh(new THREE.CylinderGeometry(.1,.2,7,6),dark);mast.position.set(0,lot.h+3.5,0);group.add(mast);
      const beacon=mat(0xe39d83);beacon.emissive.setHex(0xff6e54);beacon.emissiveIntensity=1;
      beacon.userData.nightLight=true;beacon.userData.noPointLight=true;
      box(group,0,lot.h+7,0,.35,.4,.35,beacon,true);
    }
  }
  // Keep each house to two structural draw calls, including its gable and roof planes.
  const byMaterial=new Map<THREE.MeshStandardMaterial,THREE.Mesh[]>();
  for(const {mesh,material} of structures){const meshes=byMaterial.get(material)??[];meshes.push(mesh);byMaterial.set(material,meshes);}
  structures.length=0;
  for(const [material,meshes] of byMaterial){
    if(meshes.length===1){structures.push({mesh:meshes[0],material});continue;}
    const pieces=meshes.map(mesh=>{mesh.updateMatrix();const piece=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();return piece.applyMatrix4(mesh.matrix);});
    const geometry=mergeGeometries(pieces,false);pieces.forEach(piece=>piece.dispose());
    if(!geometry){meshes.forEach(mesh=>structures.push({mesh,material}));continue;}
    const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
    meshes.forEach(part=>part.removeFromParent());structures.push({mesh,material});
  }
  group.updateMatrixWorld(true);
  for(const {mesh,material} of structures)register(mesh,material);
  return {group,fadeMaterials:materials,bounds:new THREE.Box3().setFromObject(group)};
}
