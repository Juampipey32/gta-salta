import * as THREE from "../vendor/three.module.min.js";
import { GTAOPass } from "../vendor/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "../vendor/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/jsm/postprocessing/OutputPass.js";
import { FullScreenQuad } from "../vendor/jsm/postprocessing/Pass.js";

// The last step does everything in one go: adds the bloom, tone maps (that part comes from
// three's OutputPass) and grades in display space: contrast, saturation, warm/cool split
// toning and a soft vignette.
const GRADE_UNIFORMS = () => ({
  tBloom: { value: null },
  uBloom: { value: 0 },
  uContrast: { value: 1.06 },
  uSaturation: { value: 1.0 },
  uShadowTint: { value: new THREE.Vector3() },
  uHighlightTint: { value: new THREE.Vector3() },
  uVignette: { value: 0.28 },
});

const GRADE_PARS = /* glsl */ `
  uniform sampler2D tBloom;
  uniform float uBloom;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uShadowTint;
  uniform vec3 uHighlightTint;
  uniform float uVignette;

  vec3 saltaGrade(vec3 c, vec2 p) {
    c = clamp(c, 0.0, 1.0);
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));

    // Split toning: tint shadows and highlights separately
    c += uShadowTint * (1.0 - smoothstep(0.0, 0.5, luma));
    c += uHighlightTint * smoothstep(0.45, 1.0, luma);

    // Saturation and S-curve contrast around mid grey
    luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(luma), c, uSaturation);
    c = (c - 0.5) * uContrast + 0.5;

    // Soft vignette
    vec2 d = p - 0.5;
    c *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
    return clamp(c, 0.0, 1.0);
  }
`;

function createFinalPass() {
  const pass = new OutputPass();
  const read = "gl_FragColor = texture2D( tDiffuse, vUv );";
  const src = pass.material.fragmentShader;
  const end = src.lastIndexOf("}");
  if (!src.includes(read)) throw new Error("OutputShader cambió");
  Object.assign(pass.uniforms, GRADE_UNIFORMS());
  pass.material.fragmentShader = (src.slice(0, end) + "gl_FragColor = vec4( saltaGrade( gl_FragColor.rgb, vUv ), 1.0 );\n}")
    .replace("void main() {", GRADE_PARS + "\nvoid main() {")
    .replace(read, read + "\ngl_FragColor.rgb += texture2D( tBloom, vUv ).rgb * uBloom;");
  pass.renderToScreen = true;
  return pass;
}

// Smooths the edges of the finished picture (FXAA): looks for a jump in brightness and blends
// along it. Much cheaper than MSAA and, unlike it, also works on the cut-out leaves.
const createEdgePass = () =>
  new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D t;
        uniform vec2 px;
        varying vec2 vUv;
        float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
        void main() {
          vec3 m = texture2D(t, vUv).rgb;
          float M = lum(m);
          float nw = lum(texture2D(t, vUv + vec2(-0.5, -0.5) * px).rgb);
          float ne = lum(texture2D(t, vUv + vec2(0.5, -0.5) * px).rgb);
          float sw = lum(texture2D(t, vUv + vec2(-0.5, 0.5) * px).rgb);
          float se = lum(texture2D(t, vUv + vec2(0.5, 0.5) * px).rgb);
          float lo = min(M, min(min(nw, ne), min(sw, se)));
          float hi = max(M, max(max(nw, ne), max(sw, se)));
          gl_FragColor = vec4(m, 1.0);
          if (hi - lo < max(0.035, hi * 0.1)) return; // flat area: nothing to smooth
          vec2 d = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
          float soft = max((nw + ne + sw + se) * 0.03, 0.008);
          d = clamp(d / (min(abs(d.x), abs(d.y)) + soft), -6.0, 6.0) * px;
          vec3 a = 0.5 * (texture2D(t, vUv - d / 6.0).rgb + texture2D(t, vUv + d / 6.0).rgb);
          vec3 b = a * 0.5 + 0.25 * (texture2D(t, vUv - d * 0.5).rgb + texture2D(t, vUv + d * 0.5).rgb);
          float B = lum(b);
          gl_FragColor.rgb = B < lo || B > hi ? a : b;
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  );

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
  // medium: bloom + grade, edges smoothed at the end (no AO: it re-renders the scene for normals)
  medium: { enabled: true, ao: false, bloom: true, msaa: 0, fxaa: true },
  // low: straight to screen, renderer tone mapping only
  low: { enabled: false, ao: false, bloom: false, msaa: 0 },
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.settings = POSTFX_QUALITY.high;
    this.scale = 1; // inner resolution, see setScale
    this.target = null;
    this.gradeKey = "sunset";
  }

  build(qualityKey) {
    const s = POSTFX_QUALITY[qualityKey] || POSTFX_QUALITY.medium;
    this.settings = s;
    this.dispose();
    if (!s.enabled) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    // Only the scene itself is drawn with MSAA; every later step works on the resolved picture
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: s.msaa });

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
          // light glows and other see-through cards are not solid either
          const m = o.material;
          if (o.visible && (o.userData.noAO || (m && !Array.isArray(m) && m.transparent && !m.depthWrite))) {
            o.visible = false;
            ao._visibilityCache.push(o);
          }
        });
      };
      this.aoPass = ao;
      this.aoTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    }

    if (s.bloom) {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.3, 0.55, 1.1);
      // bloom is all blur: it reads a half-size copy of the picture
      this.small = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
      this.copyQuad = new FullScreenQuad(
        new THREE.ShaderMaterial({
          uniforms: { t: { value: null } },
          vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
          fragmentShader: "uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = texture2D(t, vUv); }",
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        })
      );
    }

    this.gradePass = createFinalPass();
    if (s.fxaa) {
      this.graded = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); // finished picture, 8 bits
      this.edgeQuad = createEdgePass();
      this.gradePass.renderToScreen = false;
    }
    this.setSize(w, h);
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
    if (!this.target) return;
    const k = this.renderer.getPixelRatio() * this.scale;
    const W = Math.max(2, Math.round(w * k));
    const H = Math.max(2, Math.round(h * k));
    this.target.setSize(W, H);
    if (this.graded) {
      this.graded.setSize(W, H);
      this.edgeQuad.material.uniforms.px.value.set(1 / W, 1 / H);
    }
    if (this.aoPass) {
      this.aoTarget.setSize(W, H);
      // soft shading: half size is enough
      this.aoPass.setSize(Math.round(W / 2), Math.round(H / 2));
    }
    if (this.bloomPass) {
      this.small.setSize(W >> 1, H >> 1);
      this.bloomPass.setSize(W >> 1, H >> 1);
    }
  }

  // Draws the 3D picture smaller and stretches it to the screen; HUD and text stay sharp.
  setScale(k) {
    this.scale = k;
    this.setSize(window.innerWidth, window.innerHeight);
  }

  render(dt) {
    const r = this.renderer;
    if (!this.target) {
      r.render(this.scene, this.camera);
      return;
    }
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    let picture = this.target;

    const autoClear = r.autoClear;
    r.autoClear = false;
    if (this.aoPass) {
      this.aoPass.render(r, this.aoTarget, picture, dt, false);
      picture = this.aoTarget;
    }
    if (this.bloomPass) {
      this.copyQuad.material.uniforms.t.value = picture.texture;
      r.setRenderTarget(this.small);
      this.copyQuad.render(r);
      this.bloomPass.render(r, null, this.small, dt, false);
      // the blurred glow on its own, before the pass adds it to the small copy
      this.gradePass.uniforms.tBloom.value = this.bloomPass.renderTargetsHorizontal[0].texture;
    }
    this.gradePass.uniforms.uBloom.value = this.bloomPass ? 1 : 0;
    this.gradePass.render(r, this.graded, picture);
    if (this.graded) {
      this.edgeQuad.material.uniforms.t.value = this.graded.texture;
      r.setRenderTarget(null);
      this.edgeQuad.render(r);
    }
    r.autoClear = autoClear;
  }

  dispose() {
    for (const p of [this.aoPass, this.bloomPass, this.gradePass, this.target, this.aoTarget, this.small, this.graded]) p?.dispose?.();
    this.edgeQuad?.material.dispose();
    this.edgeQuad?.dispose();
    this.copyQuad?.material.dispose();
    this.copyQuad?.dispose();
    this.target = this.aoTarget = this.small = this.copyQuad = this.graded = this.edgeQuad = null;
    this.aoPass = this.bloomPass = this.gradePass = null;
  }
}
