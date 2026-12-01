import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {styleSceneObject} from './scene-look';
import {COLLISION_GROUPS} from './rules';
import {worldSurfaceHeightAt} from './world-scale';
import {CITY_SCALE} from './scale-config';
import {formatRaceTime,type TimeAttack,type RaceRecord} from './time-attack';
import type {RaceGate,TimeAttackCourse} from './time-attack-course';

function canvasTexture(width:number,height:number,draw:(ctx:CanvasRenderingContext2D)=>void):THREE.CanvasTexture {
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;draw(canvas.getContext('2d')!);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}
function arrowGeometry():THREE.ExtrudeGeometry {
  const shape=new THREE.Shape();shape.moveTo(-.18,-.72);shape.lineTo(.18,-.72);shape.lineTo(.18,.06);shape.lineTo(.55,.06);shape.lineTo(0,.82);shape.lineTo(-.55,.06);shape.lineTo(-.18,.06);shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:.11,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.025,bevelThickness:.025});geometry.rotateX(Math.PI/2);geometry.translate(0,.14,0);return geometry;
}
const glowMaterial=(color:number)=>{
  const material=new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.18,roughness:1});material.userData.keepColor=true;material.userData.noDistantGlow=true;return material;
};

/** Two visible gates and a short arrow chain guide the driver without covering the whole city. */
export class TimeAttackWorld {
  readonly group=new THREE.Group();
  readonly boardBody:CANNON.Body;
  private readonly boardTexture:THREE.CanvasTexture;
  private readonly boardMaterials:THREE.Material[]=[];
  private readonly boardBounds=new THREE.Box3();
  private readonly viewRay=new THREE.Ray();
  private readonly viewTarget=new THREE.Vector3();
  private readonly viewHit=new THREE.Vector3();
  private readonly enterPrompt:THREE.Sprite;
  private readonly gateGradient:THREE.CanvasTexture;
  private readonly turnWalls:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>[]=[];
  private readonly current:ReturnType<TimeAttackWorld['makeGate']>;
  private readonly preview:ReturnType<TimeAttackWorld['makeGate']>;
  private readonly arrows:THREE.InstancedMesh;
  private readonly cells:THREE.InstancedMesh;
  private readonly cellCaps:THREE.InstancedMesh;
  private readonly gateTextures:THREE.CanvasTexture[]=[];
  private readonly dummy=new THREE.Object3D();
  private readonly hidden=new THREE.Matrix4().makeTranslation(0,-1000,0);
  private clock=0;
  private boardOpacity=1;
  constructor(readonly course:TimeAttackCourse,boardSite={x:-36*CITY_SCALE,z:-10.8*CITY_SCALE}){
    this.group.name='Time attack gates, guidance and local ranking';this.group.userData.noVoxel=true;
    this.gateGradient=canvasTexture(64,128,c=>{
      const gradient=c.createLinearGradient(0,128,0,0);gradient.addColorStop(0,'rgba(255,255,255,.24)');gradient.addColorStop(.55,'rgba(255,255,255,.07)');gradient.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=gradient;c.fillRect(0,0,64,128);
      c.globalCompositeOperation='destination-in';const edge=c.createLinearGradient(0,0,64,0);edge.addColorStop(0,'transparent');edge.addColorStop(.09,'white');edge.addColorStop(.91,'white');edge.addColorStop(1,'transparent');c.fillStyle=edge;c.fillRect(0,0,64,128);
    });
    for(let i=0;i<course.gates.length;i++)this.gateTextures.push(canvasTexture(512,192,c=>{
      c.fillStyle=i===course.gates.length-1?'#edca88':'#d0f4ef';c.font='800 100px sans-serif';c.textAlign='center';c.textBaseline='middle';c.shadowColor='#18323c';c.shadowBlur=10;c.fillText(i===course.gates.length-1?'FINISH':String(i+1).padStart(2,'0'),256,100);
    }));
    this.current=this.makeGate(1);this.preview=this.makeGate(.28);this.group.add(this.current.root,this.preview.root);
    this.arrows=new THREE.InstancedMesh(arrowGeometry(),glowMaterial(0x8be0dd),12);this.arrows.frustumCulled=false;this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.group.add(this.arrows);
    const batteryMap=canvasTexture(128,128,c=>{c.fillStyle='#5cacac';c.fillRect(0,0,128,128);c.fillStyle='#eef5df';c.font='700 94px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('N',64,70);});
    const batteryMaterial=glowMaterial(0xb1ede5);batteryMaterial.map=batteryMap;
    this.cells=new THREE.InstancedMesh(new THREE.BoxGeometry(.63,.64,.8),batteryMaterial,course.cells.length);this.cellCaps=new THREE.InstancedMesh(new THREE.BoxGeometry(.28,.1,.32),glowMaterial(0xe1e9cd),course.cells.length);
    for(const mesh of [this.cells,this.cellCaps]){mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.group.add(mesh);}
    this.makeStartGrid();
    const enterMap=canvasTexture(256,192,c=>{
      c.strokeStyle='#ffffff';c.lineWidth=6;c.lineCap='round';c.lineJoin='round';c.shadowColor='#18323e';c.shadowBlur=8;
      c.beginPath();c.roundRect(17,29,222,134,17);c.stroke();
      c.lineWidth=9;c.beginPath();c.moveTo(183,65);c.lineTo(183,88);c.quadraticCurveTo(183,108,160,108);c.lineTo(77,108);c.stroke();
      c.beginPath();c.moveTo(103,82);c.lineTo(77,108);c.lineTo(103,134);c.stroke();
    });
    this.enterPrompt=new THREE.Sprite(new THREE.SpriteMaterial({map:enterMap,transparent:true,depthWrite:false,toneMapped:false,opacity:0}));
    this.enterPrompt.name='Floating Enter start key';this.enterPrompt.position.set(course.start.x,course.start.y+2.2,course.start.z);this.enterPrompt.scale.set(1.25,.9375,1);this.enterPrompt.visible=false;this.group.add(this.enterPrompt);
    const prohibitionMap=canvasTexture(512,256,c=>{
      const gradient=c.createLinearGradient(0,256,0,0);gradient.addColorStop(0,'rgba(226,95,85,.2)');gradient.addColorStop(1,'rgba(226,95,85,0)');c.fillStyle=gradient;c.fillRect(0,0,512,256);
      for(const x of [86,256,426]){c.fillStyle='rgba(197,72,68,.82)';c.strokeStyle='rgba(255,236,222,.95)';c.lineWidth=5;c.beginPath();c.arc(x,111,35,0,Math.PI*2);c.fill();c.stroke();c.fillStyle='#fff0dd';c.fillRect(x-22,106,44,10);}
      c.fillStyle='rgba(255,223,198,.55)';for(let x=-24;x<512;x+=40){c.beginPath();c.moveTo(x,247);c.lineTo(x+19,247);c.lineTo(x+30,232);c.lineTo(x+11,232);c.fill();}
    });
    for(const barrier of course.turnBarriers){
      const material=new THREE.MeshBasicMaterial({map:prohibitionMap,transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true});material.userData.keepColor=true;
      const wall=new THREE.Mesh(new THREE.PlaneGeometry(barrier.width,3),material);wall.name='Do not enter · turn guidance';wall.position.set(barrier.x,barrier.y+1.5,barrier.z);wall.rotation.y=Math.atan2(barrier.nx,barrier.nz);wall.visible=false;this.turnWalls.push(wall);this.group.add(wall);
    }

    const board=new THREE.Group(),boardScale=1.32,baseY=worldSurfaceHeightAt(boardSite.x,boardSite.z);board.position.set(boardSite.x,baseY,boardSite.z);board.scale.setScalar(boardScale);board.rotation.y=boardSite.z>course.start.z?Math.PI:0;board.name='Time Attack · Local Top 5';this.group.add(board);
    const metal=new THREE.MeshStandardMaterial({color:0x536c69,roughness:1}),frame=new THREE.MeshStandardMaterial({color:0x90aaa1,roughness:1});
    const box=(w:number,h:number,d:number,x:number,y:number,z:number,material:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;board.add(mesh);return mesh;};
    for(const side of [-1,1]){box(.24,.86,.32,side*2.3,.43,0,metal);box(.65,.1,.6,side*2.3,.05,0,frame);}
    box(6.8,3.65,.42,0,2.62,0,metal);box(6.96,.16,.5,0,4.52,0,frame);
    this.boardTexture=canvasTexture(1024,768,()=>{});
    const screen=new THREE.MeshBasicMaterial({map:this.boardTexture,color:0xe4e9df,toneMapped:false});screen.userData.keepColor=true;screen.userData.displayLight=true;
    const face=new THREE.Mesh(new THREE.PlaneGeometry(6.46,3.37),screen);face.position.set(0,2.62,.25);board.add(face);
    this.boardMaterials.push(metal,frame,screen);for(const material of this.boardMaterials)material.transparent=true;
    this.boardBounds.set(new THREE.Vector3(boardSite.x-3.5*boardScale,baseY,boardSite.z-.32*boardScale),new THREE.Vector3(boardSite.x+3.5*boardScale,baseY+4.6*boardScale,boardSite.z+.32*boardScale));
    this.boardBody=new CANNON.Body({mass:0,collisionFilterGroup:COLLISION_GROUPS.GROUND,collisionFilterMask:COLLISION_GROUPS.CAR|COLLISION_GROUPS.TOY|COLLISION_GROUPS.AI});
    this.boardBody.position.set(boardSite.x,baseY,boardSite.z);
    this.boardBody.quaternion.setFromEuler(0,board.rotation.y,0);
    for(const side of [-1,1])this.boardBody.addShape(new CANNON.Box(new CANNON.Vec3(.12*boardScale,.43*boardScale,.16*boardScale)),new CANNON.Vec3(side*2.3*boardScale,.43*boardScale,0));
    this.boardBody.addShape(new CANNON.Box(new CANNON.Vec3(3.4*boardScale,1.825*boardScale,.21*boardScale)),new CANNON.Vec3(0,2.62*boardScale,0));this.boardBody.updateAABB();
    styleSceneObject(this.group);this.setRecords([]);
  }
  private makeStartGrid():void {
    const grid=new THREE.Group();grid.name='Circuit starting grid';grid.position.copy(this.course.start);grid.position.y+=.035;grid.rotation.y=this.course.startYaw;this.group.add(grid);
    const white=new THREE.MeshBasicMaterial({color:0xe2e7d9,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});white.userData.keepColor=true;
    const dark=white.clone();dark.color.setHex(0x28363d);
    const paint=(width:number,length:number,x:number,z:number,material=white)=>{const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,length),material);mesh.rotation.x=-Math.PI/2;mesh.position.set(x,0,z);grid.add(mesh);};
    // Open front, two side lines and a rear line identify the actual parking bay.
    paint(.13,4.8,-1.45,-.1);paint(.13,4.8,1.45,-.1);paint(3.03,.13,0,-2.5);
    for(let row=0;row<2;row++)for(let col=0;col<18;col++)paint(.48,.42,(col-8.5)*.48,2.55+row*.42,(row+col)%2?dark:white);
  }
  private makeGate(strength:number){
    const root=new THREE.Group();
    // Use the renderer's standard transparent material; the custom double-sided shader
    // could cover the framebuffer as gates entered and left the view.
    const material=new THREE.MeshBasicMaterial({map:this.gateGradient,color:0x67d8e0,opacity:strength,transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true});material.userData.keepColor=true;
    const wall=new THREE.Mesh(new THREE.PlaneGeometry(1,2.8),material);wall.position.y=1.4;root.add(wall);
    const poles:THREE.Mesh[]=[];for(const side of [-1,1]){const pole=new THREE.Mesh(new THREE.BoxGeometry(.1,2.1,.1),glowMaterial(0x9adfd9));pole.position.set(side*.5,1.05,0);root.add(pole);poles.push(pole);}
    const labelMaterial=new THREE.SpriteMaterial({map:this.gateTextures[0],transparent:true,depthWrite:false,toneMapped:false,opacity:strength});const label=new THREE.Sprite(labelMaterial);label.position.y=2.85;label.scale.set(2.1,.788,1);root.add(label);
    return {root,wall,poles,label,material,strength};
  }
  private positionGate(visual:ReturnType<TimeAttackWorld['makeGate']>,gate:RaceGate):void {
    visual.root.position.set(gate.x,gate.y,gate.z);visual.root.rotation.y=Math.atan2(gate.nx,gate.nz);visual.wall.scale.x=gate.width;
    visual.poles.forEach((pole,i)=>pole.position.x=(i===0?-1:1)*gate.width/2);
    visual.label.position.x=-gate.width/2+.9;
    const labelMaterial=visual.label.material,map=this.gateTextures[gate.index-1];if(labelMaterial.map!==map){labelMaterial.map=map;labelMaterial.needsUpdate=true;}
    visual.material.color.setHex(gate.finish?0xeac781:0x67d8e0);
  }
  setRecords(records:RaceRecord[]):void {
    const c=(this.boardTexture.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle='#182b36';c.fillRect(0,0,1024,768);c.textBaseline='middle';c.textAlign='left';
    c.fillStyle='#e5c385';c.font='700 68px sans-serif';c.fillText('TIME ATTACK',55,73);
    c.fillStyle='#b2d9dc';c.font='500 28px sans-serif';c.fillText('LOCAL TOP 5',57,139);
    c.fillStyle='#7f9aa3';c.font='500 27px sans-serif';c.fillText('RANK',55,210);c.fillText('NAME',185,210);c.fillText('TIME',585,210);
    if(!records.length){c.fillStyle='#bbcece';c.font='500 47px sans-serif';c.fillText('첫 번째 기록을 남겨 보세요',110,419);}
    records.slice(0,5).forEach((record,index)=>{
      const y=280+index*78;c.fillStyle=index===0?'#eccf8d':'#d6e3df';c.font='700 46px sans-serif';c.fillText(String(index+1).padStart(2,'0'),65,y);
      c.font='700 37px sans-serif';c.fillText(record.name,185,y,330);c.font='700 58px monospace';c.fillText(formatRaceTime(record.timeMs),575,y);
    });
    this.boardTexture.needsUpdate=true;
  }
  update(race:TimeAttack,dt:number,camera?:THREE.Camera,playerPosition?:{x:number;y:number;z:number}):void {
    this.clock+=dt;const active=race.guidanceVisible;
    const promptOpacity=this.enterPrompt.material.opacity,promptTarget=race.phase==='idle'&&race.ready?1:0;
    this.enterPrompt.material.opacity=THREE.MathUtils.lerp(promptOpacity,promptTarget,1-Math.exp(-dt*12));this.enterPrompt.visible=this.enterPrompt.material.opacity>.01;
    this.enterPrompt.position.y=this.course.start.y+2.2+Math.sin(this.clock*2)*.05;
    this.turnWalls.forEach((wall,index)=>{
      const barrier=this.course.turnBarriers[index];wall.visible=active&&barrier.distance>race.progress-14&&barrier.distance<race.progress+105;
      if(camera){const distance=Math.abs((camera.position.x-barrier.x)*barrier.nx+(camera.position.z-barrier.z)*barrier.nz);wall.material.opacity=THREE.MathUtils.smoothstep(distance,2,6);}
    });
    if(camera&&playerPosition){
      this.viewTarget.set(playerPosition.x,playerPosition.y+.55,playerPosition.z);this.viewRay.origin.copy(camera.position);this.viewRay.direction.subVectors(this.viewTarget,camera.position);const distance=this.viewRay.direction.length();this.viewRay.direction.normalize();
      const hit=this.viewRay.intersectBox(this.boardBounds,this.viewHit),blocked=!!hit&&camera.position.distanceTo(this.viewHit)<distance;
      this.boardOpacity=THREE.MathUtils.lerp(this.boardOpacity,blocked ? .08 : 1,1-Math.exp(-dt*15));
      for(const material of this.boardMaterials){material.opacity=this.boardOpacity;material.depthWrite=this.boardOpacity>.98;}
    }
    this.current.root.visible=this.preview.root.visible=this.arrows.visible=this.cells.visible=this.cellCaps.visible=active;
    if(!active)return;
    this.positionGate(this.current,this.course.gates[race.checkpoint]);
    const upcoming=this.course.gates[race.checkpoint+1];this.preview.root.visible=!!upcoming;if(upcoming)this.positionGate(this.preview,upcoming);
    if(camera)for(const visual of [this.current,this.preview]){
      this.viewTarget.subVectors(camera.position,visual.root.position);const normalDistance=Math.abs(this.viewTarget.x*Math.sin(visual.root.rotation.y)+this.viewTarget.z*Math.cos(visual.root.rotation.y));
      const fade=THREE.MathUtils.smoothstep(normalDistance,2,7);visual.material.opacity=visual.strength*fade;visual.label.material.opacity=visual.strength*THREE.MathUtils.smoothstep(this.viewTarget.length(),3,9);
    }
    let count=0;for(let distance=Math.ceil((race.progress+8)/11)*11;distance<Math.min(this.course.length,race.progress+120)&&count<12;distance+=11){
      const p=this.course.at(distance),next=this.course.at(distance+.8);this.dummy.position.set(p.x,p.y+.2,p.z);this.dummy.rotation.set(0,Math.atan2(next.x-p.x,next.z-p.z),0);this.dummy.scale.setScalar(.95);this.dummy.updateMatrix();this.arrows.setMatrixAt(count++,this.dummy.matrix);
    }
    this.arrows.count=count;this.arrows.instanceMatrix.needsUpdate=true;
    this.course.cells.forEach((cell,index)=>{
      if(race.collected.has(index)){this.cells.setMatrixAt(index,this.hidden);this.cellCaps.setMatrixAt(index,this.hidden);return;}
      this.dummy.position.set(cell.x,cell.y+.62+Math.sin(this.clock*1.6+index)*.08,cell.z);this.dummy.rotation.set(0,this.clock*.45+index,0);this.dummy.scale.setScalar(1);this.dummy.updateMatrix();this.cells.setMatrixAt(index,this.dummy.matrix);this.dummy.position.y+=.37;this.dummy.updateMatrix();this.cellCaps.setMatrixAt(index,this.dummy.matrix);
    });
    this.cells.instanceMatrix.needsUpdate=this.cellCaps.instanceMatrix.needsUpdate=true;
  }
  dispose():void {
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>([this.boardTexture,this.gateGradient,...this.gateTextures]);
    this.group.traverse(object=>{if(object instanceof THREE.Mesh){geometries.add(object.geometry);for(const material of Array.isArray(object.material)?object.material:[object.material])materials.add(material);}else if(object instanceof THREE.Sprite)materials.add(object.material);});
    for(const material of materials){const map=(material as THREE.MeshBasicMaterial).map;if(map)textures.add(map);material.dispose();}for(const geometry of geometries)geometry.dispose();for(const texture of textures)texture.dispose();this.group.removeFromParent();
  }
}
