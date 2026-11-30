import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DayNightCycle, twilightHourAt, TWILIGHT_CYCLE_SECONDS } from './day-night';
import { createSharedShaderUniforms, createSkyDomeMesh } from './shaders';
import type { DestructibleProp } from './types';

test('moving between fixtures never teleports a point light while it is visibly lit',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0xd1e6ee);
  const shared=createSharedShaderUniforms(),sky=createSkyDomeMesh(shared);
  const material=new THREE.MeshStandardMaterial({emissive:0xffd89c,emissiveIntensity:1});material.userData.nightLight=true;
  for(let i=0;i<20;i++){const fixture=new THREE.Mesh(new THREE.BoxGeometry(.2,.1,.2),material);fixture.position.set(i*5,4,i%2*4);scene.add(fixture);}
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),sky,shared,[],true);
  cycle.advance(); // Fully lit night fixtures.
  const lights=scene.children.filter((object):object is THREE.PointLight=>object instanceof THREE.PointLight);
  for(let frame=0;frame<400;frame++){
    const previous=lights.map(light=>({position:light.position.clone(),intensity:light.intensity}));
    cycle.update(1/60,{x:frame<90?2:frame<220?55:90,y:0,z:0});
    lights.forEach((light,i)=>{
      if(previous[i].intensity>.03)assert.ok(light.position.distanceTo(previous[i].position)<.001,'an illuminated slot jumped to a different fixture');
    });
  }
  assert.ok(lights.some(light=>light.intensity>1),'nearby fixtures never turned on');
  cycle.dispose();
});

test('dimmed cached lamp materials still illuminate after refresh and smashed lamps turn off',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0xd1e6ee);
  const shared=createSharedShaderUniforms(),material=new THREE.MeshStandardMaterial({emissive:0xffcf99,emissiveIntensity:.25});
  const bulb=new THREE.Mesh(new THREE.SphereGeometry(.2),material),group=new THREE.Group();bulb.position.y=4;group.add(bulb);scene.add(group);
  const prop={kind:'lamp',mesh:group,smashed:false} as DestructibleProp;
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),createSkyDomeMesh(shared),shared,[prop],true);
  cycle.advance();
  const lights=scene.children.filter((object):object is THREE.PointLight=>object instanceof THREE.PointLight);
  for(let i=0;i<60;i++)cycle.update(1/60,{x:0,y:0,z:0});
  assert.ok(lights.some(light=>light.intensity>10),'cached bulb was not registered');
  prop.smashed=true;
  for(let i=0;i<100;i++)cycle.update(1/60,{x:0,y:0,z:0});
  assert.ok(lights.every(light=>light.intensity<.03),'a smashed lamp kept lighting the road');
  cycle.dispose();
});

test('small movements around equally close lamps never pulse a still-nearby light',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x293d58);
  const shared=createSharedShaderUniforms(),material=new THREE.MeshStandardMaterial({emissive:0xffd89c});material.userData.nightLight=true;
  for(const [x,z] of [[-10,0],[10,0],[0,9.98]]){const bulb=new THREE.Mesh(new THREE.SphereGeometry(.2),material);bulb.position.set(x,4,z);scene.add(bulb);}
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),createSkyDomeMesh(shared),shared,[],true);cycle.advance();
  const lights=scene.children.filter((object):object is THREE.PointLight=>object instanceof THREE.PointLight);
  for(let i=0;i<180;i++)cycle.update(1/60,{x:-.02,y:0,z:0});
  let minimum=Infinity,maximum=0;
  for(let i=0;i<300;i++){
    cycle.update(1/60,{x:Math.floor(i/15)%2?.02:-.02,y:0,z:0});
    const brightness=lights.filter(light=>Math.abs(light.position.x+10)<.001).reduce((total,light)=>total+light.intensity,0);minimum=Math.min(minimum,brightness);maximum=Math.max(maximum,brightness);
  }
  assert.ok(minimum>10&&maximum-minimum<.5,'a nearby lamp flickers when nearest-light rankings swap: '+JSON.stringify({minimum,maximum}));cycle.dispose();
});

test('a newly approached lamp fades in before the previous lamp has gone dark',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x293d58);
  const shared=createSharedShaderUniforms(),material=new THREE.MeshStandardMaterial({emissive:0xffd89c});material.userData.nightLight=true;
  for(const x of [-3,3,15]){const bulb=new THREE.Mesh(new THREE.SphereGeometry(.2),material);bulb.position.set(x,4,0);scene.add(bulb);}
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),createSkyDomeMesh(shared),shared,[],true);cycle.advance();
  for(let i=0;i<120;i++)cycle.update(1/60,{x:0,y:0,z:0});
  cycle.update(.3,{x:13,y:0,z:0});
  const lights=scene.children.filter((object):object is THREE.PointLight=>object instanceof THREE.PointLight);
  assert.ok(lights.some(light=>Math.abs(light.position.x-15)<.001&&light.intensity>1),'new lamp waited for an empty light slot');
  assert.ok(lights.some(light=>Math.abs(light.position.x+3)<.001&&light.intensity>1),'old lamp was cut off rather than faded');cycle.dispose();
});

test('lights belonging to a collapsed building turn off and return when it is restored',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x293d58);
  const shared=createSharedShaderUniforms(),material=new THREE.MeshStandardMaterial({emissive:0xffd89c});material.userData.nightLight=true;
  const building=new THREE.Group(),bulb=new THREE.Mesh(new THREE.BoxGeometry(2,.1,.1),material);bulb.position.y=4;building.add(bulb);scene.add(building);
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),createSkyDomeMesh(shared),shared,[],true);cycle.advance();
  const lights=scene.children.filter((object):object is THREE.PointLight=>object instanceof THREE.PointLight);
  const run=()=>{for(let i=0;i<120;i++)cycle.update(1/60,{x:0,y:0,z:0});};
  run();assert.ok(lights.some(light=>light.intensity>10));building.visible=false;run();assert.ok(lights.every(light=>light.intensity<.03));building.visible=true;run();assert.ok(lights.some(light=>light.intensity>10));cycle.dispose();
});


test('the automatic cycle stays between dusk and night for multiple complete periods',()=>{
  assert.equal(twilightHourAt(0),17.5);
  assert.equal(twilightHourAt(TWILIGHT_CYCLE_SECONDS/2),22.25);
  for(let elapsed=0;elapsed<=TWILIGHT_CYCLE_SECONDS*3;elapsed+=.5){
    const hour=twilightHourAt(elapsed);
    assert.ok(hour>=17.5&&hour<=22.25,'the clock entered daylight at '+hour);
    assert.ok(Math.abs(hour-twilightHourAt(elapsed+TWILIGHT_CYCLE_SECONDS))<1e-10);
  }
});

test('manual time switching alternates warm dusk and night without selecting daytime',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x293d58);
  const shared=createSharedShaderUniforms(),sky=createSkyDomeMesh(shared),sun=new THREE.DirectionalLight();
  const cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,sun,new THREE.HemisphereLight(),new THREE.DirectionalLight(),sky,shared,[],true);
  const player={x:0,y:0,z:0};cycle.update(0,player);
  const duskIntensity=sun.intensity,duskSky=(sky.material as THREE.ShaderMaterial).uniforms.uHorizon.value.clone();
  assert.ok(duskIntensity>0&&duskIntensity<2);
  for(let i=0;i<3;i++){
    cycle.advance();cycle.update(0,player);assert.equal(sun.intensity,0);
    cycle.advance();cycle.update(0,player);assert.equal(sun.intensity,duskIntensity);
    assert.ok((sky.material as THREE.ShaderMaterial).uniforms.uHorizon.value.equals(duskSky));
  }
  cycle.dispose();
});

test('advertising screens stay readable instead of inheriting the streetlamp glow at night',()=>{
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x293d58);const material=new THREE.MeshStandardMaterial({emissive:0xffffff});material.userData.nightLight=true;material.userData.displayLight=true;material.userData.noPointLight=true;scene.add(new THREE.Mesh(new THREE.PlaneGeometry(10,5),material));
  const shared=createSharedShaderUniforms(),cycle=new DayNightCycle({toneMappingExposure:1} as THREE.WebGLRenderer,scene,new THREE.DirectionalLight(),new THREE.HemisphereLight(),new THREE.DirectionalLight(),createSkyDomeMesh(shared),shared,[],true);
  cycle.advance();cycle.update(0,{x:0,y:0,z:0});assert.ok(material.emissiveIntensity<.16);assert.ok(material.emissiveIntensity>.03);cycle.dispose();
});
