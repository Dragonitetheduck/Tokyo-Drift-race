import * as THREE from 'three';

export interface AnimeToonOptions {
  shadowTint?: number;
  rimColor?: number;
  rimStrength?: number;
  rimPower?: number;
  specSharpness?: number;
  specBoost?: number;
}

export interface AnimeToonUniforms {
  uAnimeShadowTint: { value: THREE.Color };
  uAnimeRimColor: { value: THREE.Color };
  uAnimeRimStrength: { value: number };
  uAnimeRimPower: { value: number };
  uAnimeSpecSharpness: { value: number };
  uAnimeSpecBoost: { value: number };
}

/**
 * Upgrades a MeshStandardMaterial or MeshPhysicalMaterial into an authentic
 * anime cel-PBR shader via onBeforeCompile:
 * - Preserves Three.js shadow maps, clearcoat, and skybox IBL reflections
 * - Quantizes direct lighting into a crisp 3-band anime cel ramp
 * - Tints shadowed zones toward cool indigo-violet rather than muddy black
 * - Adds crisp stylized specular glints and Fresnel rim highlights
 */
export function applyAnimeToonShader<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: AnimeToonOptions = {}
): T {
  const uniforms: AnimeToonUniforms = {
    uAnimeShadowTint: { value: new THREE.Color(options.shadowTint ?? 0x453b82) },
    uAnimeRimColor: { value: new THREE.Color(options.rimColor ?? 0x38bdf8) },
    uAnimeRimStrength: { value: options.rimStrength ?? 0.55 },
    uAnimeRimPower: { value: options.rimPower ?? 2.8 },
    uAnimeSpecSharpness: { value: options.specSharpness ?? 1.25 },
    uAnimeSpecBoost: { value: options.specBoost ?? 1.25 },
  };

  material.userData.animeUniforms = uniforms;
  material.customProgramCacheKey = () => 'apex-anime-cel-pbr-v1';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAnimeShadowTint = uniforms.uAnimeShadowTint;
    shader.uniforms.uAnimeRimColor = uniforms.uAnimeRimColor;
    shader.uniforms.uAnimeRimStrength = uniforms.uAnimeRimStrength;
    shader.uniforms.uAnimeRimPower = uniforms.uAnimeRimPower;
    shader.uniforms.uAnimeSpecSharpness = uniforms.uAnimeSpecSharpness;
    shader.uniforms.uAnimeSpecBoost = uniforms.uAnimeSpecBoost;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uAnimeShadowTint;
        uniform vec3 uAnimeRimColor;
        uniform float uAnimeRimStrength;
        uniform float uAnimeRimPower;
        uniform float uAnimeSpecSharpness;
        uniform float uAnimeSpecBoost;`
      )
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>

        void RE_Direct_AnimeToon(
          const in IncidentLight directLight,
          const in vec3 geometryPosition,
          const in vec3 geometryNormal,
          const in vec3 geometryViewDir,
          const in vec3 geometryClearcoatNormal,
          const in PhysicalMaterial material,
          inout ReflectedLight reflectedLight
        ) {
          float rawNL = dot( geometryNormal, directLight.direction );
          float band1 = smoothstep( -0.06, 0.05, rawNL );
          float band2 = smoothstep( 0.42, 0.52, rawNL );
          float celFactor = mix( 0.16, mix( 0.64, 1.15, band2 ), band1 );
          vec3 shadowTint = mix( uAnimeShadowTint, vec3( 1.0 ), band1 );
          vec3 irradiance = celFactor * shadowTint * directLight.color;

          vec3 halfDir = normalize( directLight.direction + geometryViewDir );
          float dotNH = saturate( dot( geometryNormal, halfDir ) );
          float specThresh = mix( 0.965, 0.72, material.roughness );
          float specWidth = mix( 0.014, 0.045, material.roughness ) / max( uAnimeSpecSharpness, 0.25 );
          float celSpec = smoothstep( specThresh - specWidth, specThresh + specWidth, dotNH );
          reflectedLight.directSpecular += directLight.color * celSpec * uAnimeSpecBoost * ( 0.35 + 0.65 * ( 1.0 - material.roughness ) ) * material.specularColorBlended;

          #ifdef USE_CLEARCOAT
            float dotNHcc = saturate( dot( geometryClearcoatNormal, halfDir ) );
            float ccSpec = smoothstep( 0.915, 0.945, dotNHcc ) * material.clearcoat;
            clearcoatSpecularDirect += directLight.color * ccSpec * 0.65;
          #endif

          reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );
        }

        #undef RE_Direct
        #define RE_Direct RE_Direct_AnimeToon`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float animeFresnel = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), uAnimeRimPower );
        float animeRimMask = smoothstep( 0.38, 0.74, animeFresnel );
        reflectedLight.indirectSpecular += uAnimeRimColor * animeRimMask * uAnimeRimStrength;
        reflectedLight.indirectDiffuse *= mix( uAnimeShadowTint, vec3( 1.0 ), 0.52 );`
      );
  };

  material.needsUpdate = true;
  return material;
}

/**
 * Inverted-hull anime ink contour outline shader using blended radial + vertex-normal
 * extrusion to maintain crisp contours without sharp-edge cracks on multi-mesh GLB models.
 */
export function createInkOutlineMaterial(
  thickness: number,
  colorHex = 0x100d24,
  center = new THREE.Vector3(0, 0.55, 0),
  radialMix = 0.25
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uThickness: { value: thickness },
      uCenter: { value: center },
      uRadialMix: { value: radialMix },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      uniform float uThickness;
      uniform vec3 uCenter;
      uniform float uRadialMix;
      void main() {
        vec3 radDir = normalize(position - uCenter);
        vec3 nDir = length(normal) > 0.001 ? normalize(normal) : radDir;
        vec3 extrudeDir = normalize(mix(nDir, radDir, uRadialMix));
        vec3 pos = position + extrudeDir * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}
