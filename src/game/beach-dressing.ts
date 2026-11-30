import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {distanceToStreets,isHarborBeach} from './city-plan';
import {groundHeightAt,COLLISION_GROUPS} from './rules';
import {softBox} from './environment-art';
import type {FixtureCollider,RegisterFixture} from './urban-dressing';

/** Beach clusters occupy the cleared shoreline, leaving the bridge and streets open. */
export function buildBeachDressing(scene:THREE.Scene,collider:FixtureCollider,addToy:(mesh:THREE.Group,body:CANNON.Body)=>void,register:RegisterFixture):void {
  const group=new THREE.Group();group.name='Harbor beach umbrellas and seaside objects';
  const mat=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:.85});
  const wood=mat(0xb19b76),cream=mat(0xe8d6ac),teal=mat(0x6faaa3),coral=mat(0xcf8b78),yellow=mat(0xd9b873),metal=mat(0x687f7d);
  const cloth=[teal,coral,yellow],white=new THREE.Color(0xe9d9bb);
  function box(parent:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,material:THREE.Material){
    const mesh=new THREE.Mesh(softBox(w,h,d,.035),material);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  function bucket(x:number,z:number,index:number){
    const y=groundHeightAt(x,z),mesh=new THREE.Group(),color=cloth[index%3];
    const shell=new THREE.Mesh(new THREE.CylinderGeometry(.46,.34,.76,12,1,true),color);shell.material=color.clone();(shell.material as THREE.MeshStandardMaterial).side=THREE.DoubleSide;
    const bottom=new THREE.Mesh(new THREE.CylinderGeometry(.34,.34,.08,12),color);bottom.position.y=-.36;
    const rim=new THREE.Mesh(new THREE.TorusGeometry(.46,.045,5,12),cream);rim.rotation.x=Math.PI/2;rim.position.y=.38;
    const handle=new THREE.Mesh(new THREE.TorusGeometry(.43,.035,5,14,Math.PI),metal);handle.position.y=.38;
    mesh.add(shell,bottom,rim,handle);mesh.traverse(object=>{if(object instanceof THREE.Mesh)object.castShadow=object.receiveShadow=true;});
    const body=new CANNON.Body({mass:2,shape:new CANNON.Box(new CANNON.Vec3(.46,.43,.46)),linearDamping:.4,angularDamping:.45,allowSleep:true,collisionFilterGroup:COLLISION_GROUPS.TOY,collisionFilterMask:-1});
    body.position.set(x,y+.44,z);body.quaternion.setFromEuler(0,index*1.3,0);body.updateAABB();mesh.position.set(x,y+.44,z);mesh.quaternion.set(body.quaternion.x,body.quaternion.y,body.quaternion.z,body.quaternion.w);register('trashCan',mesh,60);
  }
  for(const side of [-1,1])for(let i=0;i<8;i++){
    const x=side*(62+i*35),z=281+(i%3)*9;
    if(!isHarborBeach(x,z,0)||distanceToStreets(x,z)<7)continue;
    const y=groundHeightAt(x,z),cluster=new THREE.Group();cluster.position.set(x,y,z);cluster.userData.lodDistance=145;
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.065,.09,3.3,8),wood);pole.position.y=1.65;pole.castShadow=true;cluster.add(pole);
    const positions:number[]=[],colors:number[]=[],color=new THREE.Color();
    for(let panel=0;panel<10;panel++){
      const a=panel/10*Math.PI*2,b=(panel+1)/10*Math.PI*2;
      positions.push(0,3.9,0,Math.cos(a)*2.65,3.05,Math.sin(a)*2.65,Math.cos(b)*2.65,3.05,Math.sin(b)*2.65);
      color.copy(panel%2?white:cloth[i%3].color);for(let v=0;v<3;v++)color.toArray(colors,colors.length);
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();
    const canopy=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.93,side:THREE.DoubleSide}));canopy.castShadow=canopy.receiveShadow=true;cluster.add(canopy);

    for(const offset of [-1.5,1.5]){
      const towel=box(cluster,offset,.045,1.1,1.25,.07,2.9,cloth[(i+1)%3]);towel.rotation.y=offset*.06;
      box(cluster,offset,.48,-.4,1.18,.12,1.9,cream);
      const back=box(cluster,offset,.95,-1.35,1.18,1.1,.12,cloth[(i+2)%3]);back.rotation.x=-.35;
      for(const leg of [-.45,.45])box(cluster,offset+leg,.23,-.4,.08,.46,1.7,wood);

    }
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.65,.19,7,16),cloth[i%3]);ring.rotation.x=Math.PI/2;ring.position.set(2.7,.23,1.8);ring.castShadow=true;cluster.add(ring);
    const board=box(cluster,-2.8,.16,1.8,.8,.16,3.2,cream);board.rotation.y=.55;
    box(cluster,-2.8,.26,1.8,.13,.04,2.8,cloth[i%3]).rotation.y=.55;
    register('cafeTable',cluster,150);bucket(x+2.9,z-1.2,i);bucket(x+3.9,z-.7,i+1);
  }
  scene.add(group);
}
