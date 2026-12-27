// biome-ignore-all lint: part of the particle simulation of fx-system.js, in its style.
// biome-ignore-all format: as above.
// biome-ignore-all assist: as above.
// How the particles of one system are drawn (fx-system.js): sprites, sprites stretched along their way (trails) and
// one ribbon through all of them (ropes). A system can have more than one, and each draws every particle.
import * as THREE from "three";
import { A, AGE, C, clamp01, D2R, DT, FLIP, FRAG, LIFE, N, PX, PY, PZ, QX, QY, QZ, R, ROPE_VERT, ROT, SCALE, SEQ, TRAIL, VERT, YAW } from "./fx-shared.js";

// $overbrightfactor is a setting of the game's SpriteCard shader only; the others never read it, though some name it
const gainOf = ({ overbright, shader }) => (shader === "spritecard" && overbright > 0 ? overbright : 1);

function materialFor(sys, vertexShader, uniforms) {
	return new THREE.ShaderMaterial({
		blending: THREE.CustomBlending,
		blendDst: THREE.OneMinusSrcAlphaFactor,
		blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
		blendEquation: THREE.AddEquation,
		blendSrc: THREE.OneFactor,
		blendSrcAlpha: THREE.OneFactor,
		depthWrite: false,
		fragmentShader: FRAG,
		side: THREE.DoubleSide,
		transparent: true,
		uniforms: {
			additive: { value: sys.mat.additive ? 1 : 0 },
			addself: { value: sys.mat.addself ?? 0 },
			gain: { value: gainOf(sys.mat) },
			map: { value: sys.effect.textures[sys.def.material] },
			...uniforms,
		},
		vertexShader,
	});
}

function show(sys, geometry, material) {
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 20 + sys.index;
	sys.effect.group.add(mesh);
	return mesh;
}

function dynamic(geometry, name, count, size, Kind) {
	const a = new Kind(new Float32Array(count * size), size);
	a.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute(name, a);
	return a;
}

// orientation_type: 0 faces the camera, 1 the same but stays upright, 2 and 3 lie flat
const LIES = [0, 1, 2, 2];

class Sprites {
	constructor(sys, renderer, turn) {
		this.sys = sys;
		this.renderer = renderer;
		this.trail = renderer.fn === "render_sprite_trail";
		const geo = new THREE.InstancedBufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
		geo.setIndex([0, 1, 2, 0, 2, 3]);
		const attr = (name, size) => dynamic(geo, name, sys.max, size, THREE.InstancedBufferAttribute);
		this.aPos = attr("iPos", 3);
		this.aColor = attr("iColor", 4);
		this.aUv = attr("iUv", 4);
		this.aMisc = attr("iMisc", 4);
		this.aDir = this.trail || turn ? attr("iDir", 3) : null;
		this.mesh = show(sys, geo, materialFor(sys, VERT, {
			lies: { value: LIES[renderer.orientation_type ?? 0] ?? 0 },
			trail: { value: this.trail ? 1 : 0 },
			turn: { value: turn ? (turn.forward_angle ?? 0) * D2R : 0 },
			turns: { value: turn ? 1 : 0 },
		}));
	}

	// the way behind particle o in viewer axes: as long as the game draws its trail, in game units
	behind(o) {
		const d = this.sys.data;
		const r = this.renderer;
		const x = d[o + QX] - d[o + PX], y = d[o + QY] - d[o + PY], z = d[o + QZ] - d[o + PZ];
		const l = Math.hypot(x, y, z);
		if (l < 1e-6) return [0, 0, 0, 0];
		let long = 1;
		if (this.trail) {
			long = (l / DT) * d[o + TRAIL];
			const fade = r["length fade in time"] ?? 0;
			if (fade > 0 && d[o + AGE] < fade) long *= d[o + AGE] / fade;
			long = Math.min(Math.max(long, r["min length"] ?? 0), r["max length"] ?? 2000);
		}
		return [(y / l) * long, (z / l) * long, (x / l) * long, long];
	}

	upload(origin) {
		const { count, data: d, effect, mat } = this.sys;
		const size = SCALE * effect.scale;
		const sheet = mat.sheet;
		// some sheets start at sequence 1; one it does not have is drawn as the first it has
		const first = sheet?.find(Boolean);
		const r = this.renderer;
		const fit = r.animation_fit_lifetime, rate = r["animation rate"] ?? 0, fps = r["use animation rate as FPS"];
		for (let i = 0; i < count; i++) {
			const o = i * N;
			let radius = d[o + R];
			if (this.aDir) {
				const [x, y, z, long] = this.behind(o);
				this.aDir.setXYZ(i, x * size, y * size, z * size);
				if (this.trail) radius = Math.min(radius, long);
			}
			// game (x forward, y left, z up) -> viewer (x, y up, z forward)
			this.aPos.setXYZ(i, origin.x + d[o + PY] * size, origin.y + d[o + PZ] * size, origin.z + d[o + PX] * size);
			this.aColor.setXYZW(i, d[o + C], d[o + C + 1], d[o + C + 2], clamp01(d[o + A]));
			this.aMisc.setXYZW(i, radius * size, d[o + ROT], d[o + FLIP], d[o + YAW]);
			const seq = sheet?.[d[o + SEQ]] ?? first;
			if (seq?.frames.length) {
				const n = seq.frames.length;
				const f = fit ? Math.min(n - 1, Math.floor((d[o + AGE] / d[o + LIFE]) * n)) : Math.floor(d[o + AGE] * rate * (fps ? 1 : n)) % n;
				const uv = seq.frames[f];
				this.aUv.setXYZW(i, uv[0], uv[1], uv[2], uv[3]);
			} else this.aUv.setXYZW(i, 0, 0, 1, 1);
		}
		this.mesh.geometry.instanceCount = count;
		for (const a of [this.aPos, this.aColor, this.aMisc, this.aUv, this.aDir]) if (a) a.needsUpdate = true;
	}
}

// Catmull-Rom between b and c at t
const curve = (a, b, c, e, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a)));

class Rope {
	constructor(sys, renderer) {
		this.sys = sys;
		this.parts = Math.max(1, Math.round(renderer.subdivision_count ?? 1) + 1);
		// the picture repeats along the ribbon: one length of it in game units, and how fast it runs
		this.repeat = 1 / Math.max((sys.mat.h ?? 128) * (renderer.texel_size ?? 4), 1e-3);
		this.scroll = (renderer.texture_scroll_rate ?? 0) * this.repeat;
		const map = sys.effect.textures[sys.def.material];
		map.wrapT = THREE.RepeatWrapping;
		map.needsUpdate = true;
		this.room = 0;
		this.mesh = show(sys, new THREE.BufferGeometry(), materialFor(sys, ROPE_VERT, {}));
		this.make(32);
	}

	// room for `points` places along the ribbon, two corners each
	make(points) {
		this.mesh.geometry.dispose();
		const geo = new THREE.BufferGeometry();
		const attr = (name, size) => dynamic(geo, name, points * 2, size, THREE.BufferAttribute);
		this.aPos = attr("position", 3);
		this.aAlong = attr("along", 3);
		this.aColor = attr("iColor", 4);
		this.aMisc = attr("iMisc", 4);
		const index = new Uint32Array((points - 1) * 6);
		for (let i = 0; i < points - 1; i++) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
		geo.setIndex(new THREE.BufferAttribute(index, 1));
		this.mesh.geometry = geo;
		this.room = points;
	}

	upload(origin) {
		const { count, data: d, effect } = this.sys;
		const size = SCALE * effect.scale;
		const points = count > 1 ? (count - 1) * this.parts + 1 : 0;
		if (points > this.room) this.make(Math.max(points, this.room * 2));
		const p = [0, 0, 0], last = [0, 0, 0];
		let way = this.sys.time * this.scroll;
		for (let i = 0; i < points; i++) {
			const at = Math.min(Math.floor(i / this.parts), count - 2), t = i / this.parts - at;
			const o1 = at * N, o2 = o1 + N, o0 = Math.max(at - 1, 0) * N, o3 = Math.min(at + 2, count - 1) * N;
			for (let k = 0; k < 3; k++) p[k] = curve(d[o0 + PX + k], d[o1 + PX + k], d[o2 + PX + k], d[o3 + PX + k], t);
			if (i > 0) way += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) * this.repeat;
			// the direction of the ribbon here, from a small step along the curve
			const s = t < 0.5 ? 0.02 : -0.02, a = [0, 0, 0];
			for (let k = 0; k < 3; k++) a[k] = (curve(d[o0 + PX + k], d[o1 + PX + k], d[o2 + PX + k], d[o3 + PX + k], t + s) - p[k]) / s;
			const mix = (f) => d[o1 + f] + (d[o2 + f] - d[o1 + f]) * t;
			for (let side = 0; side < 2; side++) {
				const v = i * 2 + side;
				this.aPos.setXYZ(v, origin.x + p[1] * size, origin.y + p[2] * size, origin.z + p[0] * size);
				this.aAlong.setXYZ(v, a[1], a[2], a[0]);
				this.aColor.setXYZW(v, mix(C), mix(C + 1), mix(C + 2), clamp01(mix(A)));
				// the game's ribbon is as wide as the radius, so half of it to each side
				this.aMisc.setXYZW(v, mix(R) * size * 0.5, side * 2 - 1, side, way);
			}
			last[0] = p[0]; last[1] = p[1]; last[2] = p[2];
		}
		this.mesh.geometry.setDrawRange(0, Math.max(points - 1, 0) * 6);
		this.aPos.needsUpdate = this.aAlong.needsUpdate = this.aColor.needsUpdate = this.aMisc.needsUpdate = true;
	}
}

// everything that draws the system; none without its picture
export function drawsOf(sys) {
	if (!(sys.mat && sys.effect.textures[sys.def.material])) return [];
	const turn = sys.def.renderers.find((r) => r.fn === "render_screen_velocity_rotate");
	return sys.def.renderers.flatMap((r) => {
		if (r.fn === "render_rope") return [new Rope(sys, r)];
		return r.fn === "render_animated_sprites" || r.fn === "render_sprite_trail" ? [new Sprites(sys, r, turn)] : [];
	});
}
