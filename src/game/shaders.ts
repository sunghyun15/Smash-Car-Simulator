import * as THREE from 'three';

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
    uSunDir: { value: new THREE.Vector3(64, 92, 48).normalize() },
    // Bruno Simon MeshDefaultMaterial signature palette: warm sunlit key + cool violet-indigo shadow + terracotta bounce
    uSunColor: { value: new THREE.Color(0xfff4e0) },
    uShadowColor: { value: new THREE.Color(0x766aa6) },
    uBounceColor: { value: new THREE.Color(0xeca16d) },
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
  const shadowStrength = options?.shadowStrength ?? 0.68;
  const bounceStrength = hasBounce ? (options?.bounceStrength ?? 0.34) : 0.0;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uShadowColor = shared.uShadowColor;
    shader.uniforms.uBounceColor = shared.uBounceColor;
    shader.uniforms.uShadowStrength = { value: shadowStrength };
    shader.uniforms.uBounceStrength = { value: bounceStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vBsWorldPos;
         varying vec3 vBsWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 bsWPos = modelMatrix * vec4(transformed, 1.0);
         vBsWorldPos = bsWPos.xyz;
         vBsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uSunDir;
         uniform vec3 uSunColor;
         uniform vec3 uShadowColor;
         uniform vec3 uBounceColor;
         uniform float uShadowStrength;
         uniform float uBounceStrength;
         varying vec3 vBsWorldPos;
         varying vec3 vBsWorldNormal;`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `// Bruno Simon core shadow wrap + colored shadow tint + ground light bounce
         vec3 bsN = normalize(vBsWorldNormal);
         float bsNdotL = dot(bsN, normalize(uSunDir));
         float coreShadow = smoothstep(0.32, -0.24, bsNdotL);

         float directLum = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
         float expectedDirect = max(0.02, dot(diffuseColor.rgb, vec3(0.3)) * max(0.0, bsNdotL) * 0.55);
         float castShadow = smoothstep(0.65, 0.08, directLum / expectedDirect) * smoothstep(0.02, 0.18, bsNdotL);
         float combinedShadow = clamp(max(coreShadow, castShadow * 0.85), 0.0, 1.0);

         vec3 bsShadowCol = diffuseColor.rgb * uShadowColor;
         vec3 warmLit = outgoingLight * mix(vec3(1.0), uSunColor, 0.42);
         outgoingLight = mix(warmLit, mix(outgoingLight, bsShadowCol, 0.78), combinedShadow * uShadowStrength);

         if (uBounceStrength > 0.001) {
           float bOrient = smoothstep(-0.18, 0.75, -bsN.y);
           float bDist = pow(clamp((18.0 - max(0.0, vBsWorldPos.y)) / 18.0, 0.0, 1.0), 2.0);
           vec3 bounceCol = mix(uBounceColor, diffuseColor.rgb * uBounceColor * 1.25, 0.35);
           outgoingLight = mix(outgoingLight, bounceCol, bOrient * bDist * uBounceStrength);
         }
         #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `bruno-simon-${shadowStrength.toFixed(2)}-${bounceStrength.toFixed(2)}`;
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

        vec3 zenithCol = vec3(0.24, 0.54, 0.90);
        vec3 midSkyCol = vec3(0.60, 0.81, 0.97);
        vec3 horizonCol = vec3(0.98, 0.82, 0.69);

        vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.24, h));
        sky = mix(sky, zenithCol, smoothstep(0.20, 0.85, h));

        // Warm Bruno-Simon golden-peach horizon glow around sun azimuth
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        sky += vec3(1.0, 0.72, 0.45) * pow(sunDot, 4.2) * 0.34;
        sky += vec3(1.0, 0.95, 0.84) * smoothstep(0.9965, 0.9994, sunDot) * 1.15;

        if (h > 0.03) {
          vec2 uv = dir.xz / (h + 0.25) * 1.4 + vec2(uTime * 0.008, uTime * 0.004);
          float c = noise(uv * 2.2) * 0.65 + noise(uv * 4.8) * 0.35;
          float cloudMask = smoothstep(0.58, 0.84, c) * smoothstep(0.03, 0.22, h) * 0.24;
          sky = mix(sky, vec3(1.0, 0.98, 0.94), cloudMask);
        }

        gl_FragColor = vec4(sky, 1.0);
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
         vec2 gridUv = abs(fract(vTerrainWorldPos.xz * 0.125 - 0.5) - 0.5) / 0.022;
         float gridLine = 1.0 - min(min(gridUv.x, gridUv.y), 1.0);
         float flatMask = smoothstep(0.90, 0.99, vTerrainWorldNorm.y) * smoothstep(-0.3, 0.2, vTerrainWorldPos.y);
         float outerFade = 1.0 - smoothstep(300.0, 620.0, length(vTerrainWorldPos.xz));
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.92 + vec3(0.06, 0.03, 0.01), gridLine * flatMask * outerFade * 0.36);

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
      .replace(
        '#include <tonemapping_fragment>',
        `vec3 tNorm = normalize(vTerrainWorldNorm);
         float tCoreShadow = smoothstep(0.28, -0.22, dot(tNorm, normalize(uSunDir)));
         vec3 tShadowCol = diffuseColor.rgb * uShadowColor;
         outgoingLight = mix(outgoingLight, mix(outgoingLight, tShadowCol, 0.74), tCoreShadow * 0.62);
         #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'stylized-terrain-v4';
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
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         varying vec3 vWaterWorldPos;
         varying float vWaveHeight;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wPosPre = modelMatrix * vec4(transformed, 1.0);
         float wave = sin(wPosPre.x * 0.16 + uTime * 2.1) * 0.14
                    + cos(wPosPre.z * 0.22 + uTime * 1.6) * 0.12
                    + sin((wPosPre.x + wPosPre.z) * 0.11 - uTime * 1.3) * 0.08;
         transformed.y += wave;
         vWaveHeight = wave;
         vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         varying vec3 vWaterWorldPos;
         varying float vWaveHeight;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float distNorthShore = abs(vWaterWorldPos.z - 130.0);
         float distSouthShore = abs(vWaterWorldPos.z - 262.0);
         float nearShore = smoothstep(24.0, 2.0, min(distNorthShore, distSouthShore));
         vec3 deepCol = vec3(0.04, 0.44, 0.78);
         vec3 shallowCol = vec3(0.16, 0.76, 0.86);
         diffuseColor.rgb = mix(deepCol, shallowCol, nearShore);

         float crest = smoothstep(0.14, 0.30, vWaveHeight);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.96, 1.0), crest * 0.42);

         float foamLine = sin(min(distNorthShore, distSouthShore) * 1.4 - uTime * 2.8 + sin(vWaterWorldPos.x * 0.15));
         float foam = smoothstep(0.62, 0.92, foamLine) * smoothstep(10.5, 0.5, min(distNorthShore, distSouthShore));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.97, 0.99, 1.0), foam * 0.78);`,
      );
  };
  mat.customProgramCacheKey = () => 'stylized-water-v2';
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
