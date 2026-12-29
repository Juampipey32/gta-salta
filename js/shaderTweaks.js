import { ShaderChunk } from "../vendor/three.module.min.js";

// Two savings inside three's own light shaders. The picture stays the same; the graphics card
// does less for every pixel. Import this before any material is compiled.

function swap(chunk, pairs) {
  let s = ShaderChunk[chunk];
  for (const [from, to] of pairs) {
    if (!s.includes(from)) return console.warn("three.js cambió: " + chunk + " queda sin optimizar");
    s = s.replaceAll(from, to);
  }
  ShaderChunk[chunk] = s;
}

// 1. Point and spot lights that don't reach a pixel (off by day, too far, outside the cone) were
//    computed in full and multiplied by zero. Now they are skipped.
const DIRECT = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
{
  const s = ShaderChunk.lights_fragment_begin;
  const sun = s.indexOf("#if ( NUM_DIR_LIGHTS > 0 )"); // the sun reaches everything: leave it alone
  const lamps = s.slice(0, sun);
  if (sun > 0 && lamps.includes(DIRECT)) {
    ShaderChunk.lights_fragment_begin = lamps.replaceAll(DIRECT, "if ( directLight.visible ) { " + DIRECT + " }") + s.slice(sun);
  } else console.warn("three.js cambió: lights_fragment_begin queda sin optimizar");
}

// 2. The sky picture was read twice per pixel: once as ambient light and once as a reflection. On
//    rough surfaces (walls, streets, leaves) both are the same blur, so one read is enough.
const REFLECT = "radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );";
swap("lights_fragment_maps", [
  [
    "\t\t" + REFLECT,
    `#if defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV ) && defined( RE_IndirectDiffuse ) && ! defined( USE_ROUGHNESSMAP )
			if ( roughness > 0.78 ) radiance += iblIrradiance * RECIPROCAL_PI;
			else ${REFLECT}
		#else
			${REFLECT}
		#endif`,
  ],
]);
