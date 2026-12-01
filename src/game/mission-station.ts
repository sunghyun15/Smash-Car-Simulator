import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {COLLISION_GROUPS} from './rules';
import {worldSurfaceHeightAt} from './world-scale';
import {styleSceneObject} from './scene-look';

function texture(w:number,h:number,draw:(c:CanvasRenderingContext2D)=>void){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;draw(canvas.getContext('2d')!);const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;return map;}

/** Start bay, floating Enter key and named ranking board for a local challenge. */
export class MissionStation {
  readonly group=new THREE.Group();readonly boardBody:CANNON.Body;
  private readonly screen:THREE.CanvasTexture;private readonly prompt:THREE.Sprite;
  private readonly boardMaterials:THREE.Material[]=[];private readonly bounds=new THREE.Box3();
  private readonly ray=new THREE.Ray();private readonly target=new THREE.Vector3();private readonly hit=new THREE.Vector3();
  private opacity=1;private clock=0;
  constructor(private readonly start:{x:number;y:number;z:number},yaw:number,site:{x:number;z:number},private readonly title:string,private readonly valueLabel:string,private readonly subtitle='LOCAL TOP 5',accent=0xe5c385,checker=false,boardYaw?:number){
    this.group.name=title+' · mission station';this.group.userData.noVoxel=true;
    const bay=new THREE.Group();bay.position.copy(start);bay.position.y+=.035;bay.rotation.y=yaw;this.group.add(bay);
    const paint=new THREE.MeshBasicMaterial({color:accent,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});paint.userData.keepColor=true;
    const mark=(w:number,h:number,x:number,z:number,material=paint)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),material);m.rotation.x=-Math.PI/2;m.position.set(x,0,z);bay.add(m);};
    mark(.13,4.8,-1.45,-.1);mark(.13,4.8,1.45,-.1);mark(3.03,.13,0,-2.5);
    if(checker){const dark=paint.clone();dark.color.setHex(0x28363d);for(let row=0;row<2;row++)for(let col=0;col<18;col++)mark(.48,.42,(col-8.5)*.48,2.55+row*.42,(row+col)%2?dark:paint);}
    else{mark(.13,.8,-1.45,2.3);mark(.13,.8,1.45,2.3);}
    const enter=texture(256,192,c=>{c.strokeStyle='#fff';c.lineWidth=6;c.lineCap='round';c.lineJoin='round';c.shadowColor='#18323e';c.shadowBlur=8;c.beginPath();c.roundRect(17,29,222,134,17);c.stroke();c.lineWidth=9;c.beginPath();c.moveTo(183,65);c.lineTo(183,88);c.quadraticCurveTo(183,108,160,108);c.lineTo(77,108);c.stroke();c.beginPath();c.moveTo(103,82);c.lineTo(77,108);c.lineTo(103,134);c.stroke();});
    this.prompt=new THREE.Sprite(new THREE.SpriteMaterial({map:enter,transparent:true,depthWrite:false,toneMapped:false,opacity:0}));this.prompt.name='Floating Enter start key';this.prompt.position.set(start.x,start.y+2.2,start.z);this.prompt.scale.set(1.25,.9375,1);this.prompt.visible=false;this.group.add(this.prompt);
    const scale=1.32,y=worldSurfaceHeightAt(site.x,site.z),board=new THREE.Group();board.name=title+' · Local Top 5';board.position.set(site.x,y,site.z);board.scale.setScalar(scale);board.rotation.y=boardYaw??(site.z>start.z?Math.PI:0);this.group.add(board);
    const metal=new THREE.MeshStandardMaterial({color:0x536c69,roughness:1,transparent:true}),frame=new THREE.MeshStandardMaterial({color:0x90aaa1,roughness:1,transparent:true});
    const box=(w:number,h:number,d:number,x:number,y:number,z:number,material:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;board.add(mesh);};
    for(const side of [-1,1]){box(.24,.86,.32,side*2.3,.43,0,metal);box(.65,.1,.6,side*2.3,.05,0,frame);}box(6.8,3.65,.42,0,2.62,0,metal);box(6.96,.16,.5,0,4.52,0,frame);
    this.screen=texture(1024,768,()=>{});const display=new THREE.MeshBasicMaterial({map:this.screen,color:0xe4e9df,toneMapped:false,transparent:true});display.userData.keepColor=true;display.userData.displayLight=true;
    const face=new THREE.Mesh(new THREE.PlaneGeometry(6.46,3.37),display);face.position.set(0,2.62,.25);board.add(face);this.boardMaterials.push(metal,frame,display);
    this.bounds.setFromObject(board);
    this.boardBody=new CANNON.Body({mass:0,collisionFilterGroup:COLLISION_GROUPS.GROUND,collisionFilterMask:COLLISION_GROUPS.CAR|COLLISION_GROUPS.TOY|COLLISION_GROUPS.AI});this.boardBody.position.set(site.x,y,site.z);this.boardBody.quaternion.setFromEuler(0,board.rotation.y,0);
    for(const side of [-1,1])this.boardBody.addShape(new CANNON.Box(new CANNON.Vec3(.12*scale,.43*scale,.16*scale)),new CANNON.Vec3(side*2.3*scale,.43*scale,0));this.boardBody.addShape(new CANNON.Box(new CANNON.Vec3(3.4*scale,1.825*scale,.21*scale)),new CANNON.Vec3(0,2.62*scale,0));this.boardBody.updateAABB();
    styleSceneObject(this.group);this.setRecords([]);
  }
  setRecords(rows:readonly {name:string;value:string}[]):void {
    const c=(this.screen.image as HTMLCanvasElement).getContext('2d')!;c.fillStyle='#182b36';c.fillRect(0,0,1024,768);c.textBaseline='middle';c.textAlign='left';c.fillStyle='#e5c385';c.font='700 68px sans-serif';c.fillText(this.title,55,73);c.fillStyle='#b2d9dc';c.font='500 28px sans-serif';c.fillText(this.subtitle,57,139);c.fillStyle='#7f9aa3';c.font='500 27px sans-serif';c.fillText('RANK',55,210);c.fillText('NAME',185,210);c.fillText(this.valueLabel,585,210);
    if(!rows.length){c.fillStyle='#bbcece';c.font='500 47px sans-serif';c.fillText('첫 번째 기록을 남겨 보세요',110,419);}
    rows.slice(0,5).forEach((row,index)=>{const y=280+index*78;c.fillStyle=index===0?'#eccf8d':'#d6e3df';c.font='700 46px sans-serif';c.fillText(String(index+1).padStart(2,'0'),65,y);c.font='700 37px sans-serif';c.fillText(row.name,185,y,330);c.font='700 58px monospace';c.fillText(row.value,575,y,390);});this.screen.needsUpdate=true;
  }
  update(dt:number,ready:boolean,camera?:THREE.Camera,player?:{x:number;y:number;z:number}):void {
    this.clock+=dt;this.prompt.material.opacity=THREE.MathUtils.lerp(this.prompt.material.opacity,ready?1:0,1-Math.exp(-dt*12));this.prompt.visible=this.prompt.material.opacity>.01;this.prompt.position.y=this.start.y+2.2+Math.sin(this.clock*2)*.05;
    if(camera&&player){this.target.set(player.x,player.y+.55,player.z);this.ray.origin.copy(camera.position);this.ray.direction.subVectors(this.target,camera.position);const distance=this.ray.direction.length();this.ray.direction.normalize();const hit=this.ray.intersectBox(this.bounds,this.hit),blocked=!!hit&&camera.position.distanceTo(this.hit)<distance;this.opacity=THREE.MathUtils.lerp(this.opacity,blocked ? .08 : 1,1-Math.exp(-dt*15));for(const m of this.boardMaterials){m.opacity=this.opacity;m.depthWrite=this.opacity>.98;}}
  }
  dispose():void {
    const materials=new Set<THREE.Material>(),geometries=new Set<THREE.BufferGeometry>(),maps=new Set<THREE.Texture>();this.group.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}else if(o instanceof THREE.Sprite)materials.add(o.material);});for(const m of materials){const map=(m as THREE.MeshBasicMaterial).map;if(map)maps.add(map);m.dispose();}for(const g of geometries)g.dispose();for(const map of maps)map.dispose();this.group.removeFromParent();
  }
}
