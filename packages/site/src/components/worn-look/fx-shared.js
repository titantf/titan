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
export const LIFE0 = 27, RSPD0 = 28, TRAIL0 = 29, YAW = 30;
export const N = 31;

export const smooth = (t) => t * t * (3 - 2 * t);
export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
// v between a and b as the same part of the way from lo to hi; a may be the larger one
export const remap = (v, a, b, lo, hi) => lo + (hi - lo) * (a === b ? (v >= a ? 1 : 0) : clamp01((v - a) / (b - a)));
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

// lies: 0 faces the camera, 1 faces it but stays upright, 2 lies flat. trail: stretched from the particle along iDir.
// turns: rolled to the way it moves on the screen. iDir: the way behind the particle, in the scene.
export const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iColor; attribute vec4 iUv; attribute vec4 iMisc; // size, rotation, flip, yaw
attribute vec3 iDir;
uniform float lies; uniform float trail; uniform float turns; uniform float turn;
varying vec2 vUv; varying vec4 vColor;
void main() {
	vec2 c = position.xy;
	vec3 at = (viewMatrix * vec4(iPos, 1.0)).xyz;
	vec3 back = (viewMatrix * vec4(iDir, 0.0)).xyz;
	if (trail > 0.5) {
		vec3 side = cross(at, back);
		float l = length(side);
		at += back * (c.y + 1.0) * 0.5 + (l > 1e-9 ? side / l : vec3(1.0, 0.0, 0.0)) * c.x * iMisc.x;
	} else {
		float a = iMisc.y;
		if (turns > 0.5 && dot(back.xy, back.xy) > 0.0) a = atan(-back.y, -back.x) + turn;
		if (lies > 1.5) a += iMisc.w;
		float s = sin(a), k = cos(a);
		vec2 r = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * iMisc.x;
		if (lies > 1.5) at = (viewMatrix * vec4(iPos + vec3(r.x, 0.0, -r.y), 1.0)).xyz;
		else {
			vec3 up = vec3(0.0, 1.0, 0.0), right = vec3(1.0, 0.0, 0.0);
			vec3 sky = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
			if (lies > 0.5 && length(sky.xy) > 1e-3) { up = sky; right = normalize(vec3(sky.y, -sky.x, 0.0)); }
			if (iMisc.w != 0.0) right = right * cos(iMisc.w) + cross(right, up) * sin(iMisc.w);
			at += right * r.x + up * r.y;
		}
	}
	gl_Position = projectionMatrix * vec4(at, 1.0);
	float u = (c.x * (iMisc.z > 0.5 ? -1.0 : 1.0) + 1.0) * 0.5;
	vUv = vec2(mix(iUv.x, iUv.z, u), mix(iUv.y, iUv.w, (1.0 - c.y) * 0.5));
	vColor = iColor;
}`;
// a ribbon: along is its direction, iMisc half its width, the side (-1 or 1) and the place in the picture
export const ROPE_VERT = /* glsl */ `
attribute vec3 along; attribute vec4 iColor; attribute vec4 iMisc;
varying vec2 vUv; varying vec4 vColor;
void main() {
	vec3 at = (viewMatrix * vec4(position, 1.0)).xyz;
	vec3 side = cross(at, (viewMatrix * vec4(along, 0.0)).xyz);
	float l = length(side);
	if (l > 1e-9) at += side / l * iMisc.x * iMisc.y;
	gl_Position = projectionMatrix * vec4(at, 1.0);
	vUv = iMisc.zw;
	vColor = iColor;
}`;
// as the game's own SpriteCard shader: gain is the material's brightness and counts for every kind; what adds itself
// on top (addself) keeps covering what is behind it, also in an additive material
export const FRAG = /* glsl */ `
uniform sampler2D map; uniform float additive; uniform float addself; uniform float gain;
varying vec2 vUv; varying vec4 vColor;
void main() {
	vec4 t = texture2D(map, vUv); // sRGB texture: the sampler returns linear light
	vec3 rgb = t.rgb * pow(vColor.rgb, vec3(2.2)) * gain;
	float a = t.a * vColor.a;
	gl_FragColor = vec4(rgb * a * (1.0 + gain * addself * vColor.a), additive > 0.5 && addself == 0.0 ? 0.0 : a);
	#include <colorspace_fragment>
}`;
