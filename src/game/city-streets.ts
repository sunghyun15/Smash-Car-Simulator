import * as THREE from 'three';
import { STREETS, sampleStreet, streetWithinClearance, footwayStreetAt, localStreetClearance, type StreetSample } from './city-plan';
import type {SidewalkCollisionPatch} from './sidewalk-physics';

export const ROAD_HEIGHT=.105,SIDEWALK_HEIGHT=.42;
export function footwaySurfaceHeightAt(x:number,z:number):number {
  const street=footwayStreetAt(x,z);return street?footwayHeight(x,z,street):0;
}
export function footwayHeight(x:number,z:number,streetId:string):number {
  const gates=[[64,-10.5,25,9],[-64,-10.5,25,9],[-220,-10.5,38,9],[-220,10.5,85,9],[-92,10.5,13,11],[-139,10.5,20,10],[57,10.5,8,10]];
  let blend=THREE.MathUtils.smoothstep(localStreetClearance(x,z,streetId),2,4.5);for(const [cx,cz,w,d] of gates){const distance=Math.max(Math.abs(x-cx)-w/2,Math.abs(z-cz)-d/2);blend=Math.min(blend,THREE.MathUtils.smoothstep(distance,0,2));}
  return THREE.MathUtils.lerp(ROAD_HEIGHT+.025,SIDEWALK_HEIGHT,blend);
}
export function buildStreetNetwork(scene: THREE.Scene, asphalt: THREE.Material, paving: THREE.Material, heightAt: (x:number,z:number)=>number,collider?:(patch:SidewalkCollisionPatch)=>void): void {
  asphalt.side=THREE.DoubleSide;asphalt.polygonOffset=true;asphalt.polygonOffsetFactor=-2;asphalt.polygonOffsetUnits=-2;
  paving.polygonOffset=true;paving.polygonOffsetFactor=-2;paving.polygonOffsetUnits=-2;
  const curb = new THREE.MeshStandardMaterial({color:0xbcc4c3,roughness:0.88});
  const paint = new THREE.MeshStandardMaterial({color:0xe5dfc9,roughness:0.9,polygonOffset:true,polygonOffsetFactor:-4});
  const bayPaint = new THREE.MeshStandardMaterial({color:0xcfd5d1,roughness:0.9,polygonOffset:true,polygonOffsetFactor:-4});
  const markings:number[]=[],bayMarkings:number[]=[];
  const rect=(output:number[],p:StreetSample,along:number,across:number,offset=0)=>{
    const points:number[][]=[];
    for(const [a,b] of [[-along/2,offset-across/2],[along/2,offset-across/2],[along/2,offset+across/2],[-along/2,offset+across/2]]) {
      const x=p.x+p.tx*a-p.tz*b,z=p.z+p.tz*a+p.tx*b;points.push([x,heightAt(x,z)+ROAD_HEIGHT+.025,z]);
    }
    for(const i of [0,2,1,0,3,2]) output.push(...points[i]);
  };
  for(const street of STREETS) {
    const samples=sampleStreet(street,1.5),roadHalf=street.width/2+(street.parking?2.8:0);
    const ribbon=(offset:number,width:number,up:number,material:THREE.Material,interrupt=false,profile?:readonly (readonly [number,number])[])=>{
      const steps=Math.max(1,Math.ceil(width/2)),section=profile??Array.from({length:steps+1},(_,i)=>[-width/2+width*i/steps,0] as const);
      const pos:number[]=[],uv:number[]=[],indices:number[]=[],terrain:number[]=[],columns=section.length-1;
      for(let i=0;i<samples.length;i++){
        const p=samples[i];
        for(let column=0;column<=columns;column++){
          const off=offset+section[column][0],x=p.x-p.tz*off,z=p.z+p.tx*off,ground=heightAt(x,z);terrain.push(ground);
          pos.push(x,ground+(material===asphalt?up:footwayHeight(x,z,street.id))+section[column][1],z);uv.push(x/3.2,z/3.2);
          if(i<samples.length-1&&column<columns){const a=i*(columns+1)+column,b=a+columns+1;indices.push(a,a+1,b,a+1,b+1,b);}
        }
      }
      // Read the original terrain heights and apply one bounded correction per vertex.
      // Shared vertices must never accumulate lifts from neighbouring triangles.
      const lifts=new Float32Array(terrain.length);
      for(let k=0;k<indices.length;k+=3){
        const triangle=indices.slice(k,k+3);let lift=0;
        for(const weights of [[1/3,1/3,1/3],[.5,.5,0],[0,.5,.5],[.5,0,.5]]){
          let x=0,y=0,z=0;triangle.forEach((index,i)=>{x+=pos[index*3]*weights[i];y+=terrain[index]*weights[i];z+=pos[index*3+2]*weights[i];});
          lift=Math.max(lift,heightAt(x,z)-y);
        }
        if(lift>0)for(const index of triangle)lifts[index]=Math.max(lifts[index],lift);
      }
      for(let i=0;i<terrain.length;i++)pos[i*3+1]+=lifts[i];
      const faces:number[]=[];
      const clearances=interrupt?terrain.map((_,i)=>localStreetClearance(pos[i*3],pos[i*3+2],street.id)-.1):[];
      const appendFace=(a:number,b:number,c:number)=>{
        const cross=(pos[b*3+2]-pos[a*3+2])*(pos[c*3]-pos[a*3])-(pos[b*3]-pos[a*3])*(pos[c*3+2]-pos[a*3+2]);
        if(Math.abs(cross)>.00001)faces.push(a,...(cross>0?[b,c]:[c,b]));
      };
      for(let k=0;k<indices.length;k+=3){
        const triangle=indices.slice(k,k+3);
        if(!interrupt||triangle.every(i=>clearances[i]>=0)){appendFace(triangle[0],triangle[1],triangle[2]);continue;}
        // Clip at the actual adjoining road edge. Dropping whole triangles leaves
        // saw-tooth paving tips sticking into crossings, especially in the near view.
        const polygon:number[]=[];
        for(let j=0;j<3;j++){
          const a=triangle[j],b=triangle[(j+1)%3],da=clearances[a],db=clearances[b];
          if(da>=0)polygon.push(a);
          if((da<0)===(db<0))continue;
          let low=0,high=1;for(let iteration=0;iteration<14;iteration++){
            const t=(low+high)/2,d=localStreetClearance(pos[a*3]+(pos[b*3]-pos[a*3])*t,pos[a*3+2]+(pos[b*3+2]-pos[a*3+2])*t,street.id)-.1;
            if((d<0)===(da<0))low=t;else high=t;
          }
          const t=da<0?high:low,index=pos.length/3;
          for(let axis=0;axis<3;axis++)pos.push(pos[a*3+axis]+(pos[b*3+axis]-pos[a*3+axis])*t);
          for(let axis=0;axis<2;axis++)uv.push(uv[a*2+axis]+(uv[b*2+axis]-uv[a*2+axis])*t);
          polygon.push(index);
        }
        for(let j=1;j+1<polygon.length;j++)appendFace(polygon[0],polygon[j],polygon[j+1]);
      }
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(faces);geometry.computeVertexNormals();
      const mesh=new THREE.Mesh(geometry,material);mesh.receiveShadow=true;mesh.renderOrder=1;mesh.name=material===asphalt?'Road surface':'Footway';mesh.userData.noVoxel=true;mesh.userData.streetId=street.id;scene.add(mesh);
    };
    ribbon(0,roadHalf*2,ROAD_HEIGHT,asphalt);
    for(const side of [-1,1]) {
      ribbon(side*(roadHalf+1.65),3.1,SIDEWALK_HEIGHT,paving,true);
      const rim=[[-.14,-.05],[-.12,-.02],[-.08,0],[-.035,.014],[.07,.014],[.12,.002],[.14,0]].map(([x,y])=>[x*side,y] as const);
      if(side<0)rim.reverse();ribbon(side*(roadHalf+.15),.28,SIDEWALK_HEIGHT,curb,true,rim);
      const walls:number[]=[];
      for(let i=0;i<samples.length-1;i++){
        const a=samples[i],b=samples[i+1],ax=a.x-a.tz*(roadHalf+.01)*side,az=a.z+a.tx*(roadHalf+.01)*side,bx=b.x-b.tz*(roadHalf+.01)*side,bz=b.z+b.tx*(roadHalf+.01)*side;
        if(streetWithinClearance((ax+bx)/2,(az+bz)/2,street.id,.4))continue;
        const ay=heightAt(ax,az),by=heightAt(bx,bz),ah=footwayHeight(ax,az,street.id),bh=footwayHeight(bx,bz,street.id);
        walls.push(ax,ay+ROAD_HEIGHT,az,bx,by+ROAD_HEIGHT,bz,ax,ay+ah-.05,az,ax,ay+ah-.05,az,bx,by+ROAD_HEIGHT,bz,bx,by+bh-.05,bz);
      }
      const wallGeometry=new THREE.BufferGeometry();wallGeometry.setAttribute('position',new THREE.Float32BufferAttribute(walls,3));wallGeometry.computeVertexNormals();
      const wall=new THREE.Mesh(wallGeometry,curb);wall.material.side=THREE.DoubleSide;wall.name='Kerb faces';wall.userData.noVoxel=true;wall.receiveShadow=true;scene.add(wall);
      if(collider)for(let i=0;i<samples.length-1;i+=3){
        const a=samples[i],b=samples[Math.min(i+3,samples.length-1)],x=(a.x+b.x)/2-(a.tz+b.tz)/2*(roadHalf+1.65)*side,z=(a.z+b.z)/2+(a.tx+b.tx)/2*(roadHalf+1.65)*side;
        if(streetWithinClearance(x,z,street.id,.75))continue;
        // The kerb remains raised in the artwork. Physics slopes up from the road,
        // stays level on the footway, then slopes down toward the adjoining lot.
        const offsets=[-1.8,-1.05,-.3,.45,1.2,2.2,2.75,3.3,3.85,4.4],weights=[0,.103515625,.5,.896484375,1,1,.896484375,.5,.103515625,0];
        const rows=[a,b].map(p=>offsets.map((offset,j)=>{
          const off=(roadHalf+offset)*side,px=p.x-p.tz*off,pz=p.z+p.tx*off;
          return [px,heightAt(px,pz)+footwayHeight(px,pz,street.id)*weights[j],pz] as [number,number,number];
        }));
        collider({strips:offsets.slice(1).map((_,j)=>[rows[0][j],rows[1][j],rows[1][j+1],rows[0][j+1]])});
      }
    }
    for(let i=3;i<samples.length-3;i++) {
      const p=samples[i];
      if(streetWithinClearance(p.x,p.z,street.id,street.width/2+8))continue;
      if(i%8===0)rect(markings,p,3.2,.13);
      if(street.parking&&i%22===0)for(const side of [-1,1]) {
        rect(bayMarkings,p,5.8,0.12,side*(street.width/2+0.12));
        rect(bayMarkings,{...p,x:p.x-p.tx*3,z:p.z-p.tz*3},0.12,2.7,side*(street.width/2+1.4));
      }
      if(street.width>=24&&i%10===0)for(const side of [-1,1])rect(bayMarkings,p,3.8,0.12,side*street.width/4);
    }
  }
  const junctions:[number,number,string,string][]=[[0,0,'central','north-south'],[-120,0,'central','downtown'],[120,0,'central','civic-block-street'],[320,0,'central','east-garden'],[0,-120,'downtown','north-south'],[0,112,'downtown','north-south']];
  for(const [x,z,first,second] of junctions)for(const [id,otherId] of [[first,second],[second,first]]){
    const street=STREETS.find(s=>s.id===id)!,other=STREETS.find(s=>s.id===otherId)!,samples=sampleStreet(street,1.5);
    const center=samples.reduce((best,p)=>Math.hypot(p.x-x,p.z-z)<Math.hypot(best.x-x,best.z-z)?p:best);
    for(const side of [-1,1]){
      const distance=center.distance+side*(other.width/2+(other.parking?2.8:0)+2.1);if(distance<0||distance>samples[samples.length-1].distance)continue;
      const p=samples.reduce((best,p)=>Math.abs(p.distance-distance)<Math.abs(best.distance-distance)?p:best);
      for(let offset=-street.width/2+.6;offset<street.width/2-.35;offset+=.95)rect(bayMarkings,{...p,x:p.x-p.tz*offset,z:p.z+p.tx*offset},2.6,.52);
    }
  }
  for(const [vertices,material] of [[markings,paint],[bayMarkings,bayPaint]] as const) {
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,material);mesh.receiveShadow=true;mesh.renderOrder=2;mesh.name='Road markings';mesh.userData.noVoxel=true;scene.add(mesh);
  }
}
