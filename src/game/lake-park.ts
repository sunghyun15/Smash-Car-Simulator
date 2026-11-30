import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { COLLISION_GROUPS } from './rules';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { naturalMaterial } from './environment-art';
import { createShrub, addMeadowDetails, addShrubInstances } from './vegetation';
import { groundHeightAt } from './rules';
import { lakeEdge, lakeRadius, LAKE } from './park-layout';
import { createLakeSurface } from './lake-water';
import {rockFragments} from './rock-fracture';
import type { LandmarkContext, FountainSource } from './district-landmarks';

/** A single connected lake park replaces the two small, disconnected ponds. */
export function buildLakePark(ctx: LandmarkContext): FountainSource[] {
  const group = new THREE.Group(); group.name = 'INJE Lake Park';
  const stone = new THREE.MeshStandardMaterial({color:0xd1cbb8,roughness:.9});
  const metal = new THREE.MeshStandardMaterial({color:0x4a6466,roughness:.65,metalness:.25});
  const wood = naturalMaterial('wood');
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material,solid=false)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
    if(solid)ctx.collider(x,y,z,w/2,h/2,d/2);return mesh;
  };
  const paths:{points:THREE.Vector3[];width:number}[]=[];
  const clearPlanting=(x:number,z:number,radius=1)=>lakeRadius(x,z)>1.08&&Math.hypot(x-57,z-54)>6.7+radius&&!(Math.abs(x-81)<6.8+radius&&Math.abs(z-29)<2+radius)&&!(Math.abs(x-38)<3+radius&&Math.abs(z-71)<2.3+radius)&&paths.every(path=>path.points.every(p=>Math.hypot(p.x-x,p.z-z)>path.width/2+radius));
  const path=(points:[number,number][],width:number,closed=false)=>{
    const curve=new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,0,z)),closed,'catmullrom',.2);
    paths.push({points:curve.getSpacedPoints(Math.ceil(curve.getLength())),width});
    const count=Math.ceil(curve.getLength()),positions:number[]=[],uv:number[]=[],indices:number[]=[];
    for(let i=0;i<=count;i++){
      const p=curve.getPointAt(i/count),t=curve.getTangentAt(i/count);
      for(const side of [-1,1]){const x=p.x-t.z*width/2*side,z=p.z+t.x*width/2*side;positions.push(x,groundHeightAt(x,z)+.085,z);uv.push(x/3.2,z/3.2);}
      if(i<count){const b=i*2;indices.push(b,b+1,b+2,b+1,b+3,b+2);}
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,ctx.paving);mesh.userData.noVoxel=true;mesh.receiveShadow=true;group.add(mesh);
  };
  path([[30,30],[75,25],[135,24],[217,24],[277,32],[283,60],[274,93],[210,96],[120,96],[50,94],[29,77]],3.6,true);
  path([[16,54],[35,54],[47,46],[57,44],[69,48],[95,55],[lakeEdge(Math.PI)[0]-7,60]],4.5);
  path([[45,56],[51,64],[62,64],[72,58]],3.4);
  path([[57,17],[57,36],[67,42],[72,54],[66,66],[58,76],[57,105]],3.6);
  path([[30,76],[53,76],[76,81],[96,94]],3.1);

  box(38,.04,71,4.4,.08,3.5,ctx.paving);
  path([[38,72],[38,75],[40,76]],2.3);

  group.add(createLakeSurface());
  ctx.minimapRects.push({x:155,z:60,w:270,d:82,label:'INJE LAKE PARK',kind:'park'});
  ctx.minimapRects.push({x:LAKE.x,z:LAKE.z,w:LAKE.rx*2,d:LAKE.rz*2,kind:'water'});

  let seed=5281;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const rockMaterial=stone.clone();rockMaterial.flatShading=true;
  const rockGeometry=new THREE.DodecahedronGeometry(1,0),rockPositions=rockGeometry.getAttribute('position');
  for(let i=0;i<rockPositions.count;i++){const x=rockPositions.getX(i),y=rockPositions.getY(i),z=rockPositions.getZ(i),bulge=1+Math.sin(x*4+z*3)*.13+Math.cos(y*6-x*2)*.08;rockPositions.setXYZ(i,x*bulge,y*bulge,z*bulge);}
  rockGeometry.computeVertexNormals();
  const rockMaterials=[0xb5b5a6,0x9daaa4,0xc2b9a3,0x8c9c94,0xa8957e].map(value=>{const material=rockMaterial.clone();material.color.setHex(value);return material;});
  for(let i=0;i<176;i++){
    const angle=random()*Math.PI*2,[edgeX,edgeZ]=lakeEdge(angle),out=1.035+random()*.18;
    const x=LAKE.x+(edgeX-LAKE.x)*out,z=LAKE.z+(edgeZ-LAKE.z)*out;
    const scale=i%13===0?2.1+random()*2.1:i%4===0?.85+random()*1.1:.15+random()*.6;
    const cluster=new THREE.Group();cluster.userData.natural=true;
    const rock=new THREE.Mesh(rockGeometry,rockMaterials[i%5]);rock.position.set(x,groundHeightAt(x,z)+scale*.2,z);rock.rotation.set(random()*.8,random()*6.28,random()*.6);rock.scale.set(scale*(.85+random()*.6),scale*(.5+random()*.4),scale);rock.castShadow=rock.receiveShadow=true;cluster.add(rock);
    const prop=ctx.fixture('rock',cluster,scale>1.2?80:25);prop.parts=rockFragments(rock,prop.mesh);
  }

  // Model the exposed soil bank as a sloping annulus above the excavated basin.
  const bankPositions:number[]=[],bankColors:number[]=[],bankIndices:number[]=[];
  const rings=[1.0,1.045,1.1,1.18,1.28],bankColor=new THREE.Color();
  for(let ring=0;ring<rings.length;ring++)for(let i=0;i<=160;i++){
    const [ex,ez]=lakeEdge(i/160*Math.PI*2),x=LAKE.x+(ex-LAKE.x)*rings[ring],z=LAKE.z+(ez-LAKE.z)*rings[ring];
    bankPositions.push(x,groundHeightAt(x,z)+.04,z);bankColor.setHex(ring<2?0xb2a282:ring===2?0xb7ae8c:0x8f9e70);bankColors.push(bankColor.r,bankColor.g,bankColor.b);
    if(ring<rings.length-1&&i<160){const a=ring*161+i,b=a+161;bankIndices.push(a,b,a+1,a+1,b,b+1);}
  }
  const bankGeometry=new THREE.BufferGeometry();bankGeometry.setAttribute('position',new THREE.Float32BufferAttribute(bankPositions,3));bankGeometry.setAttribute('color',new THREE.Float32BufferAttribute(bankColors,3));bankGeometry.setIndex(bankIndices);bankGeometry.computeVertexNormals();
  const bank=new THREE.Mesh(bankGeometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1}));bank.receiveShadow=true;group.add(bank);
  bank.name='Smooth natural lake bank';bank.userData.natural=true;
  const shoreX=lakeEdge(Math.PI)[0],start=shoreX-8,deckX=shoreX+8;
  for(let i=0;i<34;i++)box(start+i*.48,.48,60,.45,.14,4.2,wood);
  for(const z of [57.8,62.2]){box(shoreX,1.35,z,16,.08,.1,wood);for(let i=0;i<8;i++)box(start+i*2.3,.45,z,.12,2.1,.12,wood);}
  box(deckX,.5,60,7,.18,10,wood);
  for(const x of [deckX-3,deckX+3])for(const z of [55.5,64.5])box(x,-1,z,.2,3.5,.2,wood);
  for(const x of [deckX-3,deckX+3])box(x,1.4,60,.1,.1,10,wood);
  box(deckX,1.4,65,6,.1,.1,wood);

  // A shaded seating terrace stays on dry ground beside the main promenade.
  for(const x of [35,44])for(const z of [83,90])box(x,1.7,z,.2,3.4,.2,wood,true);
  for(let i=0;i<15;i++)box(34.5+i*.72,3.5,86.5,.16,.22,8.4,wood);
  for(const z of [83,90])box(39.5,3.35,z,11,.24,.2,wood);
  ctx.prop('bench',39,89,Math.PI,.1);
  for(const [x,z,rot] of [[74,30,Math.PI],[151,29,Math.PI],[230,30,Math.PI],[264,91,0],[182,91,0],[76,89,0],[32,42,Math.PI/2]])ctx.prop('bench',x,z,Math.atan2(LAKE.x-x,LAKE.z-z),groundHeightAt(x,z)+.08);
  for(let i=0;i<68;i++){
    let x=0,z=0;
    for(let attempt=0;attempt<30;attempt++){x=30+random()*250;z=i%2?20+random()*11:85+random()*14;if(clearPlanting(x,z)&&!(x>65&&x<100&&z<31)&&Math.abs(x-57)>5)break;}
    if(!clearPlanting(x,z))continue;
    ctx.prop(i%5===0?'treePine':'treeRound',x,z,random()*6.28);
    if(i%2===0&&clearPlanting(x+1.8,z+.8,1.2)){const shrub=createShrub(.8+random()*.6);shrub.position.set(x+1.8,groundHeightAt(x,z),z+.8);group.add(shrub);}
  }
  for(const [x,z] of [[24,38],[24,88],[82,98],[139,100],[208,100],[278,84],[285,46],[240,20],[163,20],[87,20]])ctx.prop('lamp',x,z,0);

  const shrubs:{x:number;y:number;z:number;scale:number}[]=[];
  for(let i=0;i<230;i++){
    let x=0,z=0;for(let attempt=0;attempt<30;attempt++){x=25+random()*258;z=20+random()*79;if(clearPlanting(x,z,1.25))break;}
    if(clearPlanting(x,z,1.25))shrubs.push({x,y:groundHeightAt(x,z),z,scale:.7+random()*1.25});
  }
  addShrubInstances(group,shrubs);
  addMeadowDetails(group,groundHeightAt,(x,z)=>clearPlanting(x,z,.35)&&Math.hypot(x-57,z-54)>7);

  // Geometric leaf litter and small flowers are decoration, with no smash score or physics body.
  const leafGeometry=new THREE.BufferGeometry();leafGeometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,-.16,-.065,.025,0,0,.04,.17,.065,.025,0],3));leafGeometry.setIndex([0,1,2,0,2,3]);leafGeometry.computeVertexNormals();
  const litter=new THREE.InstancedMesh(leafGeometry,new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,side:THREE.DoubleSide}),900);
  for(let i=0;i<900;i++){
    let x=24+random()*261,z=20+random()*80;
    while(lakeRadius(x,z)<1.08){x=24+random()*261;z=20+random()*80;}
    dummy.position.set(x,groundHeightAt(x,z)+.04,z);dummy.rotation.set(0,random()*6.28,0);dummy.scale.setScalar(.7+random()*.7);dummy.updateMatrix();litter.setMatrixAt(i,dummy.matrix);color.setHex([0xba9962,0xa88e63,0x8d9b6d,0xcfb47b][i%4]);litter.setColorAt(i,color);
  }
  litter.computeBoundingSphere();group.add(litter);
  litter.userData.natural=true;
  const flowerParts:THREE.BufferGeometry[]=[];
  for(let i=0;i<5;i++){const geometry=new THREE.SphereGeometry(.075,5,3);geometry.scale(1.1,.5,.65);geometry.translate(Math.cos(i*6.28/5)*.08,.23,Math.sin(i*6.28/5)*.08);flowerParts.push(geometry);}
  const flowers=new THREE.InstancedMesh(mergeGeometries(flowerParts)!,new THREE.MeshStandardMaterial({roughness:.85,color:0xffffff}),360);
  flowerParts.forEach(part=>part.dispose());
  for(let i=0;i<360;i++){
    const cluster=i%9,x=35+cluster*27+random()*8,z=(cluster%2?32:85)+random()*4;
    dummy.position.set(x,groundHeightAt(x,z),z);dummy.rotation.y=random()*6.28;dummy.scale.setScalar(.8+random()*.5);dummy.updateMatrix();flowers.setMatrixAt(i,dummy.matrix);color.setHex([0xe1c08d,0xd5a6a0,0xdedccc,0xb7b8cd][i%4]);flowers.setColorAt(i,color);
  }
  flowers.computeBoundingSphere();group.add(flowers);
  flowers.userData.natural=true;

  // Freestanding solid letters, anchored to a low stone plinth, about 1.6m tall.
  const glyphs:Record<string,number[][][]>={
    I:[[[.1,0],[.7,0]],[[.4,0],[.4,1]],[[.1,1],[.7,1]]],
    N:[[[.05,0],[.05,1],[.75,0],[.75,1]]],
    J:[[[.05,1],[.75,1],[.75,.2],[.6,0],[.25,0],[.05,.18]]],
    E:[[[.75,0],[.05,0],[.05,1],[.75,1]],[[.05,.5],[.6,.5]]],
    U:[[[.05,1],[.05,.2],[.2,0],[.6,0],[.75,.2],[.75,1]]],
    V:[[[.05,1],[.4,0],[.75,1]]],R:[[[.05,0],[.05,1],[.6,1],[.75,.8],[.75,.65],[.6,.5],[.05,.5]],[[.4,.5],[.8,0]]],
    S:[[[.75,.9],[.6,1],[.2,1],[.05,.85],[.05,.6],[.2,.5],[.6,.5],[.75,.35],[.75,.15],[.6,0],[.15,0],[.05,.1]]],
    T:[[[.05,1],[.75,1]],[[.4,1],[.4,0]]],Y:[[[.05,1],[.4,.55],[.75,1]],[[.4,.55],[.4,0]]],
  };
  const label='INJE',palette=[0xc88267,0x8eafa5,0xd5b77d,0x9ba9bf];
  box(81,.12,29,12.8,.24,2.5,stone,true);
  for(let index=0;index<label.length;index++){
    const letter=new THREE.Group(),body=new CANNON.Body({mass:155,linearDamping:.22,angularDamping:.35,allowSleep:true,sleepSpeedLimit:.16,sleepTimeLimit:.8,collisionFilterGroup:COLLISION_GROUPS.TOY,collisionFilterMask:COLLISION_GROUPS.GROUND|COLLISION_GROUPS.CAR|COLLISION_GROUPS.TOY|COLLISION_GROUPS.AI});
    const letterMaterial=new THREE.MeshStandardMaterial({color:palette[index],roughness:.65,metalness:.05});
    for(const line of glyphs[label[index]])for(let i=1;i<line.length;i++){
      const [a,b]=[line[i-1],line[i]],dx=(b[0]-a[0])*3,dy=(b[1]-a[1])*3,length=Math.hypot(dx,dy)+.46,angle=Math.atan2(dy,dx);
      const x=(a[0]+b[0])*1.5-1.2,y=(a[1]+b[1])*1.5-1.5;
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(length,.52,1.2),letterMaterial);mesh.position.set(x,y,0);mesh.rotation.z=angle;mesh.castShadow=mesh.receiveShadow=true;letter.add(mesh);
      const rotation=new CANNON.Quaternion();rotation.setFromEuler(0,0,angle);body.addShape(new CANNON.Box(new CANNON.Vec3(length/2,.26,.6)),new CANNON.Vec3(x,y,0),rotation);
    }
    body.position.set(81+(index-1.5)*2.9,2.0,29);body.quaternion.setFromEuler(0,Math.PI,0);letter.position.copy(body.position as unknown as THREE.Vector3);letter.quaternion.set(body.quaternion.x,body.quaternion.y,body.quaternion.z,body.quaternion.w);letter.name='Interactive '+label[index];ctx.addToy(letter,body);
  }
  // An entrance information board is visibly held by two posts, never floating.
  const information=new THREE.Group();
  for(const [x,y,w,h,mat] of [[31,1.45,3.6,1.8,wood],[29.6,.95,.12,1.9,metal],[32.4,.95,.12,1.9,metal]] as const){const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,.12),mat);mesh.position.set(x,y,57);information.add(mesh);}
  ctx.fixture('sign',information,90);

  ctx.scene.add(group);
  return [];
}
