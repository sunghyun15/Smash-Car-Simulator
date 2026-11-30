import * as CANNON from 'cannon-es';
import type {VehicleSpec} from './types';

/** A sloping skid pan meets small lips without hooking a square lower bumper into them. */
export function addPlayerCollisionShapes(body:CANNON.Body,spec:VehicleSpec):void {
  const [w,h,l]=spec.chassisSize;
  const profile=[[-l*.5,h*.04],[-l*.38,-h*.4],[l*.38,-h*.4],[l*.5,h*.04],[l*.46,h*.55],[-l*.46,h*.55]];
  const vertices=[-1,1].flatMap(side=>profile.map(([z,y])=>new CANNON.Vec3(side*w*.5,y,z)));
  const faces:number[][]=[[5,4,3,2,1,0],[6,7,8,9,10,11]];
  for(let i=0;i<6;i++)faces.push([i,(i+1)%6,(i+1)%6+6,i+6]);
  // Orient from the actual centroid rather than relying on profile winding.
  for(const face of faces){const normal=vertices[face[1]].vsub(vertices[face[0]]).cross(vertices[face[2]].vsub(vertices[face[0]]));if(normal.dot(vertices[face[0]])<0)face.reverse();}
  body.addShape(new CANNON.ConvexPolyhedron({vertices,faces}));
  body.addShape(new CANNON.Box(new CANNON.Vec3(w*.43,h*.67,l*.18)),new CANNON.Vec3(0,h*.91,l*.045));
}
