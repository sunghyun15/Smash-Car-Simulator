import * as THREE from 'three';

export interface SharedShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
}

export function createSharedShaderUniforms(): SharedShaderUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(55, 84, 42).normalize() },
  };
}

/**
 * Atmospheric sky dome with vertical sunlit azure-to-peach horizon gradient,
 * glowing solar disc + warm halo, and drifting procedural cirrus wisps.
 */
export function createSkyDomeMesh(shared: SharedShaderUniforms): THREE.Mesh {
  const geo = new THREE.SphereGeometry(490, 32, 20);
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

        vec3 zenithCol = vec3(0.26, 0.56, 0.92);
        vec3 midSkyCol = vec3(0.62, 0.83, 0.98);
        vec3 horizonCol = vec3(0.98, 0.83, 0.70);

        vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.22, h));
        sky = mix(sky, zenithCol, smoothstep(0.20, 0.85, h));

        // Warm Bruno-Simon golden-peach horizon glow around sun azimuth
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        sky += vec3(1.0, 0.72, 0.45) * pow(sunDot, 4.5) * 0.34;
        sky += vec3(1.0, 0.95, 0.84) * smoothstep(0.9965, 0.9994, sunDot) * 1.15;

        // Soft drifting high-altitude cirrus bands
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
 * Enhances terrain MeshStandardMaterial with Bruno-Simon-inspired warm sunlit
 * stylized shading, world-space ground grid accents, and shoreline sand blend
 * while preserving full PBR shadows and hemisphere lighting.
 */
export function applyStylizedTerrainShader(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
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
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNorm;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Crisp Bruno-Simon architectural ground grid & subtle warm sunlit maquette variation
         vec2 gridUv = abs(fract(vTerrainWorldPos.xz * 0.125 - 0.5) - 0.5) / 0.024;
         float gridLine = 1.0 - min(min(gridUv.x, gridUv.y), 1.0);
         float flatMask = smoothstep(0.88, 0.98, vTerrainWorldNorm.y) * smoothstep(-0.3, 0.2, vTerrainWorldPos.y);
         float outerFade = 1.0 - smoothstep(130.0, 290.0, length(vTerrainWorldPos.xz));
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.91 + vec3(0.07, 0.04, 0.02), gridLine * flatMask * outerFade * 0.42);

         // Warm sunlit elevation tint on hills + subtle cool valley grounding
         float hillWarmth = smoothstep(1.2, 13.5, vTerrainWorldPos.y);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.02, 0.91), hillWarmth * 0.55);
         float shoreMask = 1.0 - smoothstep(0.0, 1.2, abs(vTerrainWorldPos.y + 0.5));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.85, 0.64), shoreMask * 0.22);`,
      );
  };
  mat.customProgramCacheKey = () => 'stylized-terrain-v2';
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
         // Turquoise shallow water near mainland boardwalk (z~118) & Harbor Island (z~238)
         float distNorthShore = abs(vWaterWorldPos.z - 118.0);
         float distSouthShore = abs(vWaterWorldPos.z - 238.0);
         float nearShore = smoothstep(22.0, 2.0, min(distNorthShore, distSouthShore));
         vec3 deepCol = vec3(0.04, 0.44, 0.78);
         vec3 shallowCol = vec3(0.16, 0.76, 0.86);
         diffuseColor.rgb = mix(deepCol, shallowCol, nearShore);

         // Sunlit wave crest highlights & animated shore foam lines
         float crest = smoothstep(0.14, 0.30, vWaveHeight);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.96, 1.0), crest * 0.42);

         float foamLine = sin(min(distNorthShore, distSouthShore) * 1.4 - uTime * 2.8 + sin(vWaterWorldPos.x * 0.15));
         float foam = smoothstep(0.62, 0.92, foamLine) * smoothstep(10.5, 0.5, min(distNorthShore, distSouthShore));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.97, 0.99, 1.0), foam * 0.78);`,
      );
  };
  mat.customProgramCacheKey = () => 'stylized-water-v1';
}

/**
 * Glowing pulsing directional chevron boost pad shader (Bruno Simon arcade pads).
 */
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
        vec2 uv = vUv;
        float cx = abs(uv.x - 0.5) * 2.0;
        // Scrolling chevron V-pattern pointing along +Y UV
        float chevCoord = fract((uv.y - cx * 0.42) * 3.0 - uTime * 2.6);
        float chev = smoothstep(0.18, 0.32, chevCoord) * (1.0 - smoothstep(0.55, 0.72, chevCoord));
        float edgeMask = 1.0 - smoothstep(0.75, 0.98, cx);
        float endFade = smoothstep(0.0, 0.12, uv.y) * (1.0 - smoothstep(0.88, 1.0, uv.y));

        vec3 baseCol = vec3(0.06, 0.16, 0.30);
        vec3 glowCol = mix(vec3(0.14, 0.82, 0.98), vec3(0.99, 0.82, 0.18), chev);
        float border = smoothstep(0.82, 0.94, cx) * (1.0 - smoothstep(0.95, 1.0, cx));

        vec3 col = mix(baseCol, glowCol, clamp(chev * edgeMask + border * 0.9, 0.0, 1.0));
        float alpha = (0.55 + chev * 0.45 + border * 0.4) * endFade;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
  });
}

/**
 * Animated pulsing floor zone ring shader (entrance markers for Parking, Mall, Bridge, Bowling).
 */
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

/**
 * Volumetric sweeping additive beam for the Harbor Island Lighthouse.
 */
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
