import * as THREE from 'three';
import type {FracturePieceTemplate} from './types';

const chunks=new WeakMap<THREE.BufferGeometry,{geometry:THREE.BufferGeometry;center:THREE.Vector3}[]>();

/** Eight closed irregular chunks share geometry across every stone in the park. */
export function rockFragments(mesh:THREE.Mesh,wrapper:THREE.Group):FracturePieceTemplate[] {
  let pieces=chunks.get(mesh.geometry);
  if(!pieces){
    const groups=new Map<number,number[]>(),p=mesh.geometry.getAttribute('position'),index=mesh.geometry.index;
    for(let i=0;i<(index?.count??p.count);i+=3){
      const vertices=[0,1,2].map(k=>new THREE.Vector3().fromBufferAttribute(p,index?index.getX(i+k):i+k));
      const center=vertices[0].clone().add(vertices[1]).add(vertices[2]).multiplyScalar(1/3),key=(center.x>0?1:0)+(center.y>0?2:0)+(center.z>0?4:0),values=groups.get(key)??[];
      const [a,b,c]=vertices;values.push(...a.toArray(),...b.toArray(),...c.toArray());
      for(const [u,v] of [[b,a],[c,b],[a,c]])values.push(...u.toArray(),...v.toArray(),0,0,0);
      groups.set(key,values);
    }
    pieces=[...groups.values()].map(vertices=>{
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.computeVertexNormals();geometry.computeBoundingBox();const center=geometry.boundingBox!.getCenter(new THREE.Vector3());geometry.translate(-center.x,-center.y,-center.z);geometry.computeBoundingSphere();return {geometry,center};
    });chunks.set(mesh.geometry,pieces);
  }
  wrapper.updateWorldMatrix(true,true);
  const transform=wrapper.matrixWorld.clone().invert().multiply(mesh.matrixWorld),position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3();transform.decompose(position,rotation,scale);const euler=new THREE.Euler().setFromQuaternion(rotation);
  return pieces.map(piece=>({geometry:piece.geometry,material:mesh.material as THREE.Material,localPos:piece.center.clone().applyMatrix4(transform).toArray() as [number,number,number],localRot:[euler.x,euler.y,euler.z],localScale:scale.toArray() as [number,number,number]}));
}
