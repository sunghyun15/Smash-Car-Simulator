import { CITY_SCALE } from './scale-config';
import * as THREE from 'three';
import { SCENE_LOOK } from './scene-look';

export interface SharedShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uShadowColor: { value: THREE.Color };
  uBounceColor: { value: THREE.Color };
}

export function createSharedShaderUniforms(): SharedShaderUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: SCENE_LOOK.sunDirection.clone() },
    // Bruno Simon MeshDefaultMaterial signature palette: warm sunlit key + cool violet-indigo shadow + terracotta bounce
    uSunColor: { value: new THREE.Color(0xfff4e0) },
    uShadowColor: { value: new THREE.Color(SCENE_LOOK.shadow) },
    uBounceColor: { value: new THREE.Color(SCENE_LOOK.bounce) },
  };
}

/**
 * Applies Bruno Simon MeshDefaultMaterial-inspired lighting directly onto any
 * Three.js MeshStandardMaterial:
 * - Soft directional core-shadow terminator wrap
 * - Rich violet-indigo colored shadows (core + cast drop shadows)
 * - Ground terrain upward light bounce on undersides near the ground
 */
export function applyBrunoSimonLighting(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms,
  options?: {
    hasLightBounce?: boolean;
    shadowStrength?: number;
    bounceStrength?: number;
  },
): THREE.MeshStandardMaterial {
  const hasBounce = options?.hasLightBounce ?? true;
  const shadowStrength = options?.shadowStrength ?? 0.42;
  const bounceStrength = hasBounce ? (options?.bounceStrength ?? 0.16) : 0.0;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadowColor = shared.uShadowColor;
    shader.uniforms.uBounceColor = shared.uBounceColor;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLightingWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvLightingWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 vLightingWorld;
      uniform vec3 uShadowColor;
      uniform vec3 uBounceColor;
    `).replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      float directEnergy=dot(reflectedLight.directDiffuse,vec3(0.2126,0.7152,0.0722));
      float indirectEnergy=dot(reflectedLight.indirectDiffuse,vec3(0.2126,0.7152,0.0722));
      float shade=1.0-smoothstep(0.1,0.72,directEnergy/max(0.001,directEnergy+indirectEnergy));
      vec3 skyTint=uShadowColor/max(0.1,dot(uShadowColor,vec3(0.333333)));
      reflectedLight.indirectDiffuse*=mix(vec3(1.0),skyTint,shade*${shadowStrength.toFixed(3)}*0.6);
      vec3 lightingNormal=inverseTransformDirection(normal,viewMatrix);
      float nearGround=exp(-max(0.0,vLightingWorld.y)*0.12);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*uBounceColor*nearGround*
        (0.2+0.8*clamp(1.0-lightingNormal.y,0.0,1.0))*${(bounceStrength*0.24).toFixed(3)};
    `);
  };
  mat.customProgramCacheKey=()=>`outdoor-indirect-v2-${shadowStrength.toFixed(2)}-${bounceStrength.toFixed(2)}`;
  return mat;
}

/**
 * Atmospheric sky dome with vertical sunlit azure-to-peach horizon gradient,
 * glowing solar disc + warm halo, and drifting procedural cirrus wisps.
 */
export function createSkyDomeMesh(shared: SharedShaderUniforms): THREE.Mesh {
  const geo = new THREE.SphereGeometry(1180, 36, 22);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uZenith: { value: new THREE.Color(0x83a9c6) },
      uMidSky: { value: new THREE.Color(0xc2d5e1) },
      uHorizon: { value: new THREE.Color(0xdde1df) },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      uniform vec3 uZenith; uniform vec3 uMidSky; uniform vec3 uHorizon;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);

        vec3 zenithCol = uZenith;
        vec3 midSkyCol = uMidSky;
        vec3 horizonCol = uHorizon;

        vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.24, h));
        sky = mix(sky, zenithCol, smoothstep(0.20, 0.85, h));

        // Warm Bruno-Simon golden-peach horizon glow around sun azimuth
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        sky += vec3(1.0, 0.72, 0.45) * pow(sunDot, 6.0) * 0.10;
        sky += vec3(1.0, 0.95, 0.84) * smoothstep(0.9965, 0.9994, sunDot) * 1.15;

        if (h > 0.03) {
          vec2 uv = dir.xz / (h + 0.25) * 1.4 + vec2(uTime * 0.008, uTime * 0.004);
          float c = noise(uv * 2.2) * 0.65 + noise(uv * 4.8) * 0.35;
          float cloudMask = smoothstep(0.58, 0.84, c) * smoothstep(0.03, 0.22, h) * 0.065;
          sky = mix(sky, vec3(1.0, 0.98, 0.94), cloudMask);
        }

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Continuous sculpted terrain shader with Bruno Simon warm sunlit base,
 * cool violet-indigo core shadows on mountain slopes, multi-strata alpine rock + snow peaks,
 * and clean metro architectural grid.
 */
export function applyStylizedTerrainShader(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uShadowColor = shared.uShadowColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 tWorldPos = modelMatrix * vec4(transformed, 1.0);
         vTerrainWorldPos = tWorldPos.xyz;
         vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uSunDir;
         uniform vec3 uShadowColor;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Continuous earth and grass detail: no checkerboard painted onto the land.
         vec2 groundUv = vTerrainWorldPos.xz;
         float patches = sin(groundUv.x * 0.13 + sin(groundUv.y * 0.17)) * sin(groundUv.y * 0.11);
         float fineGrain = fract(sin(dot(floor(groundUv * 22.0), vec2(127.1, 311.7))) * 43758.5453);
         float grassMask = smoothstep(1.05, 1.28, diffuseColor.g / max(0.01, diffuseColor.r));
         float blades = pow(max(0.0, sin(groundUv.x * 51.0 + sin(groundUv.y * 13.0))), 14.0);
         diffuseColor.rgb *= 0.97 + patches * 0.035 + fineGrain * 0.045;
         diffuseColor.rgb += vec3(0.012, 0.018, 0.004) * blades * grassMask;

         // Sculpted slope & elevation strata: foothills -> granite cliff face -> alpine snow crest
         float slopeSteep = 1.0 - smoothstep(0.52, 0.90, vTerrainWorldNorm.y);
         float rockBand = smoothstep(10.0, 22.0, vTerrainWorldPos.y);
         vec3 rockCol = mix(vec3(0.49, 0.41, 0.39), vec3(0.37, 0.33, 0.37), sin(vTerrainWorldPos.y * 0.45) * 0.5 + 0.5);
         diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, clamp(rockBand * 0.78 + slopeSteep * 0.58 * rockBand, 0.0, 0.92));

         float snowMask = smoothstep(38.0, 54.0, vTerrainWorldPos.y) * smoothstep(0.42, 0.82, vTerrainWorldNorm.y);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.97, 1.0), snowMask * 0.92);

         float shoreMask = 1.0 - smoothstep(0.0, 1.3, abs(vTerrainWorldPos.y + 0.4));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.86, 0.66), shoreMask * 0.25);`,
      )
;
  };
  mat.customProgramCacheKey = () => 'stylized-terrain-v6';
}

/**
 * Enhances water MeshStandardMaterial with animated wave displacement,
 * shallow-shore turquoise gradient, and animated white coastal foam.
 */
export function applyStylizedWaterShader(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uCityScale={value:CITY_SCALE};
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uCityScale;
         varying vec3 vWaterWorldPos;
         varying float vWaveHeight;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wPosPre = modelMatrix * vec4(transformed, 1.0);
         vec2 waterQ=wPosPre.xz/uCityScale;
         float wave = sin(waterQ.x * .22 + uTime * 1.55) * .22
                    + cos(waterQ.y * .31 - uTime * 1.2) * .13
                    + sin((waterQ.x + waterQ.y) * .14 - uTime * .95) * .07;
         transformed.y += wave;
         vWaveHeight = wave;
         vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uCityScale;
         varying vec3 vWaterWorldPos;
         varying float vWaveHeight;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 waterQ=vWaterWorldPos.xz/uCityScale;
         float shoreDistance=max(0.0,min(waterQ.y-138.5,253.5-waterQ.y));
         float nearShore = 1.0-smoothstep(2.0,24.0,shoreDistance);
         vec3 deepCol = vec3(.045,.28,.42);
         vec3 shallowCol = vec3(.18,.48,.48);
         diffuseColor.rgb = mix(deepCol, shallowCol, nearShore);

         float crest = smoothstep(.21,.37,vWaveHeight);
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.83,.83),crest*.18);
         float phase=shoreDistance*1.35+uTime*1.65+sin(waterQ.x*.16)*.75+sin(waterQ.x*.43+uTime*.4)*.22;
         float foamLine=smoothstep(.48,.82,sin(phase));
         float bubbles=sin(waterQ.x*2.8+sin(waterQ.y*3.1+uTime))*sin(waterQ.y*4.4-uTime*1.1);
         float breakup=smoothstep(-.65,.45,bubbles);
         float foam=foamLine*(.42+breakup*.58)*(1.0-smoothstep(1.0,10.0,shoreDistance));
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93,.96,.91),foam*.88);
         diffuseColor.a=mix(diffuseColor.a,.92,foam*.65);`,
      );
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec2 normalQ=vWaterWorldPos.xz/uCityScale;
      float diagonal=.0098*cos((normalQ.x+normalQ.y)*.14-uTime*.95);
      float sx=.0484*cos(normalQ.x*.22+uTime*1.55)+diagonal+sin(normalQ.y*2.4+uTime*2.1)*.012;
      float sz=-.0403*sin(normalQ.y*.31-uTime*1.2)+diagonal+cos(normalQ.x*2.1-uTime*1.8)*.012;
      normal=normalize(mat3(viewMatrix)*vec3(-sx,1.0,-sz));`);
  };
  mat.customProgramCacheKey = () => 'stylized-water-v3-coastal-swell';
}

export function createBoostPadMaterial(shared: SharedShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float boxDist = max(abs(p.x), abs(p.y));
        float rad = length(p);
        float wave = fract(rad * 2.1 - uTime * 2.2);
        float ring = smoothstep(0.18, 0.36, wave) * (1.0 - smoothstep(0.56, 0.78, wave));
        float coreGlow = 1.0 - smoothstep(0.0, 0.45, rad);
        float border = smoothstep(0.84, 0.93, boxDist) * (1.0 - smoothstep(0.95, 1.0, boxDist));
        float inside = 1.0 - smoothstep(0.94, 1.0, boxDist);

        vec3 baseCol = vec3(0.06, 0.16, 0.32);
        vec3 glowCol = mix(vec3(0.14, 0.85, 0.99), vec3(0.99, 0.84, 0.22), ring * 0.85 + coreGlow * 0.5);
        vec3 col = mix(baseCol, glowCol, clamp(ring * 0.85 + coreGlow * 0.7 + border, 0.0, 1.0));
        float alpha = (0.58 + ring * 0.38 + border * 0.4) * inside;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
  });
}

export function createZoneRingMaterial(
  colorHex: number,
  shared: SharedShaderUniforms,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: { value: new THREE.Color(colorHex) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float outerRing = smoothstep(0.80, 0.86, r) * (1.0 - smoothstep(0.93, 0.99, r));
        float pulseR = fract(uTime * 0.65);
        float pulseRing = smoothstep(pulseR - 0.08, pulseR, r) * (1.0 - smoothstep(pulseR, pulseR + 0.08, r)) * (1.0 - pulseR);
        float alpha = clamp(outerRing * 0.78 + pulseRing * 0.65, 0.0, 0.92);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(uColor * (1.15 + pulseRing * 0.5), alpha);
      }
    `,
  });
}

export function createLighthouseBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        float lengthFade = smoothstep(0.0, 0.95, vUv.y);
        float edgeSoft = pow(abs(vNormalView.z), 1.3);
        float alpha = lengthFade * edgeSoft * 0.28;
        gl_FragColor = vec4(1.0, 0.94, 0.68, alpha);
      }
    `,
  });
}
