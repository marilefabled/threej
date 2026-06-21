import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';

// Combined post-processing pass: vignette, color grade, chromatic aberration,
// and animated film grain — all in one ShaderPass (one extra draw call).
// Add AFTER createBloom so effects run in sRGB space (after OutputPass).
//
//   const postfx = createPostFX(bloom.composer)
//   postfx.vignette.strength = 0.6
//   postfx.colorGrade.saturation = -0.15
//   postfx.chromatic.strength = 0.4
//   postfx.grain.strength = 0.03
//   loop.onFrame((t) => postfx.update(t))
export function createPostFX(composer: EffectComposer | any) {
  const uniforms = {
    tDiffuse:    { value: null },
    uTime:       { value: 0 },
    uVigStr:     { value: 0 },
    uVigSoft:    { value: 0.5 },
    uBrightness: { value: 0 },
    uContrast:   { value: 0 },
    uSaturation: { value: 0 },
    uChroma:     { value: 0 },
    uGrain:      { value: 0 },
  };

  const vertexShader = /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const fragmentShader = /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVigStr;
    uniform float uVigSoft;
    uniform float uBrightness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uChroma;
    uniform float uGrain;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 offset = (vUv - 0.5) * uChroma * 0.005;
      float r = texture2D(tDiffuse, vUv + offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - offset).b;
      vec3 col = vec3(r, g, b);

      col += uBrightness;
      col = (col - 0.5) * (1.0 + uContrast) + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.0 + uSaturation);

      float noise = rand(vUv + fract(uTime));
      col += noise * uGrain;

      float dist = length(vUv - 0.5) * 2.0;
      float vignette = 1.0 - smoothstep(uVigSoft, 1.0, dist * uVigStr);
      float vigApply = step(0.001, uVigStr);
      col *= mix(1.0, vignette, vigApply);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const pass = new ShaderPass({ uniforms, vertexShader, fragmentShader });
  composer.addPass(pass);

  return {
    pass,
    uniforms,
    update(t: number) {
      uniforms.uTime.value = t;
    },
    get vignette() {
      return {
        get strength() { return uniforms.uVigStr.value; },
        set strength(v: number) { uniforms.uVigStr.value = v; },
        get softness() { return uniforms.uVigSoft.value; },
        set softness(v: number) { uniforms.uVigSoft.value = v; },
      };
    },
    get colorGrade() {
      return {
        get brightness() { return uniforms.uBrightness.value; },
        set brightness(v: number) { uniforms.uBrightness.value = v; },
        get contrast() { return uniforms.uContrast.value; },
        set contrast(v: number) { uniforms.uContrast.value = v; },
        get saturation() { return uniforms.uSaturation.value; },
        set saturation(v: number) { uniforms.uSaturation.value = v; },
      };
    },
    get chromatic() {
      return {
        get strength() { return uniforms.uChroma.value; },
        set strength(v: number) { uniforms.uChroma.value = v; },
      };
    },
    get grain() {
      return {
        get strength() { return uniforms.uGrain.value; },
        set strength(v: number) { uniforms.uGrain.value = v; },
      };
    },
  };
}
