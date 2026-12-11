// biome-ignore-all lint: Engineering's particle simulation (hype-avatar spike, fx.js), carried over as it is so its numbers stay the same as the test viewer's; it gets the repo's style when it moves into the asset tool's package.
// biome-ignore-all format: as above.
// biome-ignore-all assist: as above.
// Shared parts of the web particle player (fx-player.js): units, the particle record layout, small math helpers,
// the seeded random and the sprite shaders.

export const SCALE = 0.0254; // game unit -> metre, same as the models
export const DT = 1 / 60;
export const D2R = Math.PI / 180;

// particle record layout
export const PX = 0, PY = 1, PZ = 2, QX = 3, QY = 4, QZ = 5, AGE = 6, LIFE = 7, R0 = 8, R = 9;
export const C0 = 10, C = 13, A0 = 16, A = 17, ROT = 18, RSPD = 19, SEQ = 20, FLIP = 21, S1 = 22, S2 = 23, S3 = 24, S4 = 25, TRAIL = 26;
export const N = 27;

export const smooth = (t) => t * t * (3 - 2 * t);
export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const biasFn = (t, b) => (b > 0 && b < 1 && b !== 0.5 ? t ** (Math.log(b) / Math.log(0.5)) : t);

export function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iColor; attribute vec4 iUv; attribute vec3 iMisc; // size, rotation, flip
uniform float flat_;
varying vec2 vUv; varying vec4 vColor;
void main() {
	vec2 c = position.xy;
	float s = sin(iMisc.y), k = cos(iMisc.y);
	vec2 r = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * iMisc.x;
	vec4 mv;
	if (flat_ > 0.5) mv = viewMatrix * vec4(iPos + vec3(r.x, 0.0, -r.y), 1.0);
	else { mv = viewMatrix * vec4(iPos, 1.0); mv.xy += r; }
	gl_Position = projectionMatrix * mv;
	float u = (c.x * (iMisc.z > 0.5 ? -1.0 : 1.0) + 1.0) * 0.5;
	vUv = vec2(mix(iUv.x, iUv.z, u), mix(iUv.y, iUv.w, (1.0 - c.y) * 0.5));
	vColor = iColor;
}`;
export const FRAG = /* glsl */ `
uniform sampler2D map; uniform float additive; uniform float addself; uniform float gain;
varying vec2 vUv; varying vec4 vColor;
void main() {
	vec4 t = texture2D(map, vUv); // sRGB texture: the sampler returns linear light
	vec3 rgb = t.rgb * pow(vColor.rgb, vec3(2.2));
	float a = t.a * vColor.a;
	gl_FragColor = additive > 0.5 ? vec4(rgb * a * gain, 0.0) : vec4(rgb * a * (1.0 + addself), a);
	#include <colorspace_fragment>
}`;
