import * as CANNON from 'cannon-es';
import type {PropKind} from './types';

export function createPropCollisionShape(kind:PropKind,halfExtents:readonly number[]):CANNON.Shape {
  return kind==='bowlingBall'?new CANNON.Sphere(halfExtents[1]):new CANNON.Box(new CANNON.Vec3(halfExtents[0],halfExtents[1],halfExtents[2]));
}
