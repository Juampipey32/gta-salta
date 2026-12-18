import * as THREE from "../vendor/three.module.min.js";
import { EffectComposer } from "../vendor/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "../vendor/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "../vendor/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "../vendor/jsm/postprocessing/ShaderPass.js";

// Final colour grade, applied after tone mapping (display space):
// contrast, saturation, warm/cool split toning and a soft vignette.
const GradeShader = {
  name: "SaltaGradeShader",
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.0 },
    uShadowTint: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
    uHighlightTint: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
    uVignette: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));

      // Split toning: tint shadows and highlights separately
      c += uShadowTint * (1.0 - smoothstep(0.0, 0.5, luma));
      c += uHighlightTint * smoothstep(0.45, 1.0, luma);

      // Saturation and S-curve contrast around mid grey
      luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma), c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;

      // Soft vignette
      vec2 d = vUv - 0.5;
      float v = 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      c *= v;

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), tex.a);
    }
  `,
};

// Per time-of-day look. Bloom threshold is in linear HDR units (before tone mapping),
// so only the sun, headlights, street lamps and lit windows glow.
export const GRADE_PRESETS = {
  morning: {
    bloom: { strength: 0.22, radius: 0.55, threshold: 1.25 },
    contrast: 1.05, saturation: 1.04,
    shadowTint: [-0.006, 0.0, 0.012], highlightTint: [0.012, 0.006, -0.004], vignette: 0.24,
  },
  noon: {
    bloom: { strength: 0.16, radius: 0.5, threshold: 1.45 },
    contrast: 1.07, saturation: 1.02,
    shadowTint: [-0.004, 0.0, 0.01], highlightTint: [0.008, 0.006, 0.0], vignette: 0.22,
  },
  sunset: {
    bloom: { strength: 0.32, radius: 0.6, threshold: 1.05 },
    contrast: 1.06, saturation: 1.06,
    shadowTint: [-0.004, -0.002, 0.016], highlightTint: [0.018, 0.006, -0.008], vignette: 0.3,
  },
  night: {
    bloom: { strength: 0.62, radius: 0.55, threshold: 0.6 },
    contrast: 1.08, saturation: 0.95,
    shadowTint: [-0.004, 0.002, 0.018], highlightTint: [0.016, 0.008, -0.004], vignette: 0.36,
  },
};

export const POSTFX_QUALITY = {
  // high: AO + bloom + grade, 4x MSAA
  high: { enabled: true, ao: true, bloom: true, msaa: 4 },
  // medium: bloom + grade, 2x MSAA (no AO: it re-renders the scene for normals)
  medium: { enabled: true, ao: false, bloom: true, msaa: 2 },
  // low: straight to screen, renderer tone mapping only
  low: { enabled: false, ao: false, bloom: false, msaa: 0 },
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.settings = POSTFX_QUALITY.high;
    this.composer = null;
    this.gradeKey = "sunset";
  }

  build(qualityKey) {
    const s = POSTFX_QUALITY[qualityKey] || POSTFX_QUALITY.medium;
    this.settings = s;
    this.dispose();
    if (!s.enabled) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = this.renderer.getPixelRatio();
    const target = new THREE.WebGLRenderTarget(w * pr, h * pr, {
      type: THREE.HalfFloatType,
      samples: s.msaa,
    });
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);

    composer.addPass(new RenderPass(this.scene, this.camera));

    if (s.ao) {
      const ao = new GTAOPass(this.scene, this.camera, w, h);
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 0.85;
      // City scale: metres. A ~2.5 m radius darkens street corners, wall bases and under trees.
      ao.updateGtaoMaterial({
        radius: 2.4,
        distanceExponent: 1.6,
        thickness: 6.0,
        scale: 1.0,
        samples: 12,
        distanceFallOff: 0.6,
        screenSpaceRadius: false,
      });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
      // The AO pre-pass draws every mesh as a solid shape and ignores leaf cut-outs, which
      // shows up as squares around foliage. Leaves and far tree cards skip it.
      const baseHide = ao._overrideVisibility.bind(ao);
      ao._overrideVisibility = () => {
        baseHide();
        this.scene.traverse((o) => {
          if (o.userData.noAO && o.visible) {
            o.visible = false;
            ao._visibilityCache.push(o);
          }
        });
      };
      composer.addPass(ao);
      this.aoPass = ao;
    }

    if (s.bloom) {
      const bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.3, 0.55, 1.1);
      composer.addPass(bloom);
      this.bloomPass = bloom;
    }

    composer.addPass(new OutputPass());

    this.gradePass = new ShaderPass(GradeShader);
    composer.addPass(this.gradePass);

    this.composer = composer;
    this.applyGrade(this.gradeKey);
  }

  applyGrade(key) {
    this.gradeKey = key;
    const g = GRADE_PRESETS[key] || GRADE_PRESETS.sunset;
    if (this.bloomPass) {
      this.bloomPass.strength = g.bloom.strength;
      this.bloomPass.radius = g.bloom.radius;
      this.bloomPass.threshold = g.bloom.threshold;
    }
    if (this.gradePass) {
      const u = this.gradePass.uniforms;
      u.uContrast.value = g.contrast;
      u.uSaturation.value = g.saturation;
      u.uShadowTint.value.set(...g.shadowTint);
      u.uHighlightTint.value.set(...g.highlightTint);
      u.uVignette.value = g.vignette;
    }
  }

  setSize(w, h) {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  render(dt) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.composer) {
      for (const p of this.composer.passes) p.dispose?.();
      this.composer.dispose();
    }
    this.composer = null;
    this.aoPass = null;
    this.bloomPass = null;
    this.gradePass = null;
  }
}
