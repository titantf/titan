// biome-ignore-all lint: Engineering's particle simulation (hype-avatar spike, fx.js), carried over as it is so its numbers stay the same as the test viewer's; it gets the repo's style when it moves into the asset tool's package.
// biome-ignore-all format: as above.
// biome-ignore-all assist: as above.
// One particle system of the web particle player (fx-player.js): spawns its particles from the game's initializers and
// emitters, runs its operators in the game's units and axes (Z up), and fills its instanced sprite mesh.
import * as THREE from "three";
import {
	A, A0, AGE, biasFn, C, C0, clamp01, D2R, DT, FLIP, FRAG, LIFE, N, PX, PY, PZ, QX, QY, QZ, R, R0, ROT, RSPD, S1, S2, S3, S4,
	SCALE, SEQ, smooth, TRAIL, VERT,
} from "./fx-shared.js";

export class Sys {
	constructor(effect, def, index) {
		this.effect = effect;
		this.def = def;
		this.index = index;
		this.max = Math.max(1, Math.min(def.max ?? 100, 2000));
		this.data = new Float32Array(this.max * N);
		this.count = 0;
		this.time = 0;
		this.acc = 0;
		this.spawned = 0;
		this.fired = new Set();
		this.cps = [[0, 0, 0]];
		this.kids = [];
		this.parent = null;
		this.hasAlphaFade = def.operators.some((o) => o.fn.startsWith("Alpha Fade"));
		this.decays = def.operators.some((o) => o.fn === "Lifespan Decay" || o.fn === "Alpha Fade and Decay");
		this.mat = effect.data.materials[def.material];
		const renderer = def.renderers.find((r) => r.fn === "render_animated_sprites");
		this.renderer = renderer;
		if (renderer && this.mat && effect.textures[def.material]) this.makeMesh(renderer);
	}

	makeMesh(renderer) {
		const geo = new THREE.InstancedBufferGeometry();
		geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
		geo.setIndex([0, 1, 2, 0, 2, 3]);
		const attr = (name, size) => {
			const a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * size), size);
			a.setUsage(THREE.DynamicDrawUsage);
			geo.setAttribute(name, a);
			return a;
		};
		this.aPos = attr("iPos", 3);
		this.aColor = attr("iColor", 4);
		this.aUv = attr("iUv", 4);
		this.aMisc = attr("iMisc", 3);
		const orient = renderer.orientation_type ?? 0;
		const material = new THREE.ShaderMaterial({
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
				additive: { value: this.mat.additive ? 1 : 0 },
				addself: { value: this.mat.addself ?? 0 },
				flat_: { value: orient === 2 || orient === 3 ? 1 : 0 },
				gain: { value: this.mat.overbright > 0 ? this.mat.overbright : 1 },
				map: { value: this.effect.textures[this.def.material] },
			},
			vertexShader: VERT,
		});
		this.mesh = new THREE.Mesh(geo, material);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 20 + this.index;
		this.effect.group.add(this.mesh);
	}

	cp(n) {
		return this.cps[n] ?? this.cps[0];
	}

	local(v) {
		const m = this.effect.basis; // columns: local axes in game world axes
		return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
	}

	spawn(n) {
		const rnd = this.effect.rnd;
		const d = this.data;
		const def = this.def;
		for (let k = 0; k < n && this.count < this.max; k++) {
			const o = this.count * N;
			let px = this.cps[0][0], py = this.cps[0][1], pz = this.cps[0][2];
			let vx = 0, vy = 0, vz = 0;
			let life = 1, radius = def.radius ?? 5, alpha = (def.color?.[3] ?? 255) / 255;
			let cr = (def.color?.[0] ?? 255) / 255, cg = (def.color?.[1] ?? 255) / 255, cb = (def.color?.[2] ?? 255) / 255;
			let rot = (def.rotation ?? 0) * D2R, rspd = (def.rotationSpeed ?? 0) * D2R, seq = def.sequence ?? 0, flip = 0, trail = 1;
			let fromSeqFps = 0;
			let skip = false;
			const between = (a, b, e) => a + (e && e !== 1 ? rnd() ** e : rnd()) * (b - a);
			const vecBetween = (a, b) => [between(a[0], b[0]), between(a[1], b[1]), between(a[2], b[2])];
			for (const i of def.initializers) {
				switch (i.fn) {
					case "Lifetime Random":
						life = between(i.lifetime_min, i.lifetime_max, i.lifetime_random_exponent);
						break;
					case "lifetime from sequence":
					case "Lifetime From Sequence":
						fromSeqFps = i["Frames Per Second"] || 30;
						break;
					case "Color Random": {
						const t = rnd();
						cr = (i.color1[0] + (i.color2[0] - i.color1[0]) * t) / 255;
						cg = (i.color1[1] + (i.color2[1] - i.color1[1]) * t) / 255;
						cb = (i.color1[2] + (i.color2[2] - i.color1[2]) * t) / 255;
						break;
					}
					case "Alpha Random":
						alpha = between(i.alpha_min, i.alpha_max, i.alpha_random_exponent) / 255;
						break;
					case "Radius Random":
						radius = between(i.radius_min, i.radius_max, i.radius_random_exponent);
						break;
					case "Rotation Random":
						rot = ((i.rotation_initial ?? 0) + between(i.rotation_offset_min, i.rotation_offset_max, i.rotation_random_exponent)) * D2R;
						break;
					case "Rotation Speed Random":
						rspd = ((i.rotation_speed_constant ?? 0) + between(i.rotation_speed_random_min ?? 0, i.rotation_speed_random_max ?? 0)) * D2R;
						if (i.randomly_flip_direction && rnd() < 0.5) rspd = -rspd;
						break;
					case "Rotation Yaw Flip Random":
						flip = rnd() < (i["Flip Percentage"] ?? 0.5) ? 1 : 0;
						break;
					case "Sequence Random":
						seq = Math.floor(between(i.sequence_min, i.sequence_max + 1));
						break;
					case "Trail Length Random":
						trail = between(i.length_min, i.length_max);
						break;
					case "Position Within Sphere Random": {
						let x, y, z, l;
						do {
							x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1;
							l = x * x + y * y + z * z;
						} while (l > 1 || l < 1e-6);
						const b = i.distance_bias ?? [1, 1, 1];
						const ab = i.distance_bias_absolute_value ?? [0, 0, 0];
						x *= b[0]; y *= b[1]; z *= b[2];
						if (ab[0]) x = Math.abs(x) * Math.sign(ab[0]);
						if (ab[1]) y = Math.abs(y) * Math.sign(ab[1]);
						if (ab[2]) z = Math.abs(z) * Math.sign(ab[2]);
						l = Math.hypot(x, y, z) || 1;
						let dir = [x / l, y / l, z / l];
						if (i["bias in local system"]) dir = this.local(dir);
						const dist = between(i.distance_min, i.distance_max);
						const c = this.cp(i.control_point_number ?? 0);
						px = c[0] + dir[0] * dist; py = c[1] + dir[1] * dist; pz = c[2] + dir[2] * dist;
						const sp = between(i.speed_min ?? 0, i.speed_max ?? 0, i.speed_random_exponent);
						const ls = this.local(vecBetween(i.speed_in_local_coordinate_system_min ?? [0, 0, 0], i.speed_in_local_coordinate_system_max ?? [0, 0, 0]));
						vx += dir[0] * sp + ls[0]; vy += dir[1] * sp + ls[1]; vz += dir[2] * sp + ls[2];
						break;
					}
					case "Position Within Box Random": {
						const c = this.cp(i["control point number"] ?? 0);
						const v = vecBetween(i.min, i.max);
						px = c[0] + v[0]; py = c[1] + v[1]; pz = c[2] + v[2];
						break;
					}
					case "Position Modify Offset Random": {
						let v = vecBetween(i["offset min"], i["offset max"]);
						if (i["offset in local space 0/1"]) v = this.local(v);
						const m = i["offset proportional to radius 0/1"] ? radius : 1;
						px += v[0] * m; py += v[1] * m; pz += v[2] * m;
						break;
					}
					case "Position From Parent Particles": {
						const p = this.parent;
						if (!p || p.count === 0) {
							skip = true;
							break;
						}
						const j = (i["Random Parent Particle Distribution"] ? Math.floor(rnd() * p.count) : this.spawned % p.count) * N;
						px = p.data[j + PX]; py = p.data[j + PY]; pz = p.data[j + PZ];
						const s = i["Inherited Velocity Scale"] ?? 0;
						vx += ((p.data[j + PX] - p.data[j + QX]) / DT) * s;
						vy += ((p.data[j + PY] - p.data[j + QY]) / DT) * s;
						vz += ((p.data[j + PZ] - p.data[j + QZ]) / DT) * s;
						break;
					}
					case "Velocity Random": {
						let x, y, z, l;
						do {
							x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1;
							l = x * x + y * y + z * z;
						} while (l > 1 || l < 1e-6);
						l = Math.sqrt(l);
						const sp = between(i.speed_min ?? 0, i.speed_max ?? 0);
						const ls = this.local(vecBetween(i.speed_in_local_coordinate_system_min ?? [0, 0, 0], i.speed_in_local_coordinate_system_max ?? [0, 0, 0]));
						vx += (x / l) * sp + ls[0]; vy += (y / l) * sp + ls[1]; vz += (z / l) * sp + ls[2];
						break;
					}
					case "Velocity Noise": {
						// approximation: the game samples a noise field; here it is a random value in the same range
						let v = vecBetween(i["output minimum"] ?? [0, 0, 0], i["output maximum"] ?? [0, 0, 0]);
						if (i["Apply Velocity in Local Space (0/1)"]) v = this.local(v);
						vx += v[0]; vy += v[1]; vz += v[2];
						break;
					}
					default:
				}
			}
			this.spawned++;
			if (skip) continue;
			if (fromSeqFps) {
				const frames = this.mat?.sheet?.[seq]?.frames.length ?? 1;
				life = frames / fromSeqFps;
			}
			d[o + PX] = px; d[o + PY] = py; d[o + PZ] = pz;
			d[o + QX] = px - vx * DT; d[o + QY] = py - vy * DT; d[o + QZ] = pz - vz * DT;
			d[o + AGE] = 0; d[o + LIFE] = Math.max(life, 1e-3);
			d[o + R0] = radius; d[o + R] = radius;
			d[o + C0] = cr; d[o + C0 + 1] = cg; d[o + C0 + 2] = cb;
			d[o + C] = cr; d[o + C + 1] = cg; d[o + C + 2] = cb;
			d[o + A0] = alpha; d[o + A] = alpha;
			d[o + ROT] = rot; d[o + RSPD] = rspd; d[o + SEQ] = seq; d[o + FLIP] = flip;
			d[o + S1] = rnd(); d[o + S2] = rnd(); d[o + S3] = rnd(); d[o + S4] = rnd(); d[o + TRAIL] = trail;
			this.count++;
		}
	}

	kill(i) {
		const last = --this.count;
		if (i !== last) this.data.copyWithin(i * N, last * N, last * N + N);
	}

	emit() {
		const t = this.time;
		for (const [n, e] of this.def.emitters.entries()) {
			const start = e.emission_start_time ?? 0;
			if (t < start) continue;
			if (e.fn === "emit_instantaneously") {
				if (!this.fired.has(n)) {
					this.fired.add(n);
					this.spawn(e.num_to_emit ?? 1);
				}
			} else {
				const dur = e.emission_duration ?? 0;
				if (dur > 0 && t > start + dur) continue;
				const rate = e.fn === "emit noise" ? ((e["emission minimum"] ?? 0) + (e["emission maximum"] ?? 0)) / 2 : (e.emission_rate ?? 0);
				this.acc += rate * DT;
				const whole = Math.floor(this.acc);
				if (whole > 0) {
					this.acc -= whole;
					this.spawn(whole);
				}
			}
		}
	}

	step() {
		const d = this.data;
		const rnd = this.effect.rnd;
		if (this.time === 0 && this.def.initial > 0) this.spawn(this.def.initial);
		this.emit();
		this.time += DT;
		for (let i = 0; i < this.count; i++) {
			const o = i * N;
			d[o + AGE] += DT;
			if (this.hasAlphaFade) d[o + A] = d[o + A0];
		}
		for (const op of this.def.operators) {
			switch (op.fn) {
				case "Movement Basic": {
					const g = op.gravity ?? [0, 0, 0];
					const drag = (1 - Math.max(0, op.drag ?? 0)) ** (DT * 30);
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						let ax = g[0], ay = g[1], az = g[2];
						for (const f of this.def.forces) {
							if (f.fn === "random force") {
								ax += f["min force"][0] + rnd() * (f["max force"][0] - f["min force"][0]);
								ay += f["min force"][1] + rnd() * (f["max force"][1] - f["min force"][1]);
								az += f["min force"][2] + rnd() * (f["max force"][2] - f["min force"][2]);
							} else if (f.fn === "Pull towards control point") {
								const c = this.cp(f["control point number"] ?? 0);
								const x = c[0] - d[o + PX], y = c[1] - d[o + PY], z = c[2] - d[o + PZ];
								const l = Math.max(Math.hypot(x, y, z), 0.01);
								const s = (f["amount of force"] ?? 0) / l ** (f["falloff power"] ?? 2) / l;
								ax += x * s; ay += y * s; az += z * s;
							} else if (f.fn === "twist around axis") {
								let a = f["twist axis"] ?? [0, 0, 1];
								if (f["object local space axis 0/1"]) a = this.local(a);
								const c = this.cps[0];
								const x = d[o + PX] - c[0], y = d[o + PY] - c[1], z = d[o + PZ] - c[2];
								const l = Math.max(Math.hypot(x, y, z), 0.01);
								const s = (f["amount of force"] ?? 0) / l;
								ax += (a[1] * z - a[2] * y) * s; ay += (a[2] * x - a[0] * z) * s; az += (a[0] * y - a[1] * x) * s;
							}
						}
						const nx = d[o + PX] + (d[o + PX] - d[o + QX]) * drag + ax * DT * DT;
						const ny = d[o + PY] + (d[o + PY] - d[o + QY]) * drag + ay * DT * DT;
						const nz = d[o + PZ] + (d[o + PZ] - d[o + QZ]) * drag + az * DT * DT;
						d[o + QX] = d[o + PX]; d[o + QY] = d[o + PY]; d[o + QZ] = d[o + PZ];
						d[o + PX] = nx; d[o + PY] = ny; d[o + PZ] = nz;
					}
					for (const k of this.def.constraints) {
						if (k.fn !== "Constrain distance to control point") continue;
						const c = this.cp(k["control point number"] ?? 0);
						const lo = k["minimum distance"] ?? 0, hi = k["maximum distance"] ?? 1e9;
						for (let i = 0; i < this.count; i++) {
							const o = i * N;
							const x = d[o + PX] - c[0], y = d[o + PY] - c[1], z = d[o + PZ] - c[2];
							const l = Math.hypot(x, y, z) || 1e-3;
							const t = l < lo ? lo / l : l > hi ? hi / l : 1;
							if (t !== 1) {
								d[o + PX] = c[0] + x * t; d[o + PY] = c[1] + y * t; d[o + PZ] = c[2] + z * t;
							}
						}
					}
					break;
				}
				case "Movement Max Velocity": {
					const m = (op["Maximum Velocity"] ?? 0) * DT;
					for (let i = 0; i < this.count && m > 0; i++) {
						const o = i * N;
						const x = d[o + PX] - d[o + QX], y = d[o + PY] - d[o + QY], z = d[o + PZ] - d[o + QZ];
						const l = Math.hypot(x, y, z);
						if (l > m) {
							d[o + PX] = d[o + QX] + (x * m) / l; d[o + PY] = d[o + QY] + (y * m) / l; d[o + PZ] = d[o + QZ] + (z * m) / l;
						}
					}
					break;
				}
				case "Movement Rotate Particle Around Axis": {
					let a = op["Rotation Axis"] ?? [0, 0, 1];
					if (op["Use Local Space"]) a = this.local(a);
					const l = Math.hypot(a[0], a[1], a[2]) || 1;
					const ux = a[0] / l, uy = a[1] / l, uz = a[2] / l;
					const ang = (op["Rotation Rate"] ?? 0) * D2R * DT;
					const cs = Math.cos(ang), sn = Math.sin(ang);
					const c = this.cp(op["Control Point"] ?? 0);
					for (let i = 0; i < this.count; i++) {
						for (const base of [PX, QX]) {
							const o = i * N + base;
							const x = d[o] - c[0], y = d[o + 1] - c[1], z = d[o + 2] - c[2];
							const dot = ux * x + uy * y + uz * z;
							d[o] = c[0] + x * cs + (uy * z - uz * y) * sn + ux * dot * (1 - cs);
							d[o + 1] = c[1] + y * cs + (uz * x - ux * z) * sn + uy * dot * (1 - cs);
							d[o + 2] = c[2] + z * cs + (ux * y - uy * x) * sn + uz * dot * (1 - cs);
						}
					}
					break;
				}
				case "Alpha Fade and Decay":
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const f = d[o + AGE] / d[o + LIFE];
						let m = 1;
						if (f < op.end_fade_in_time && op.end_fade_in_time > op.start_fade_in_time)
							m = op.start_alpha + (1 - op.start_alpha) * smooth(clamp01((f - op.start_fade_in_time) / (op.end_fade_in_time - op.start_fade_in_time)));
						else if (f >= op.start_fade_out_time && op.end_fade_out_time > op.start_fade_out_time)
							m = 1 + (op.end_alpha - 1) * smooth(clamp01((f - op.start_fade_out_time) / (op.end_fade_out_time - op.start_fade_out_time)));
						d[o + A] *= m;
					}
					break;
				case "Alpha Fade In Random":
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const span = op["fade in time min"] + d[o + S1] * (op["fade in time max"] - op["fade in time min"]);
						const f = op["proportional 0/1"] === false ? d[o + AGE] : d[o + AGE] / d[o + LIFE];
						if (span > 0 && f < span) d[o + A] *= smooth(clamp01(f / span));
					}
					break;
				case "Alpha Fade Out Random":
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const span = op["fade out time min"] + d[o + S2] * (op["fade out time max"] - op["fade out time min"]);
						const left = op["proportional 0/1"] === false ? d[o + LIFE] - d[o + AGE] : 1 - d[o + AGE] / d[o + LIFE];
						if (span > 0 && left < span) d[o + A] *= smooth(clamp01(left / span));
					}
					break;
				case "Radius Scale":
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const f = d[o + AGE] / d[o + LIFE];
						if (f < op.start_time) continue;
						let t = clamp01((f - op.start_time) / Math.max(op.end_time - op.start_time, 1e-4));
						t = op.ease_in_and_out ? smooth(t) : biasFn(t, op.scale_bias ?? 0.5);
						d[o + R] = d[o + R0] * (op.radius_start_scale + (op.radius_end_scale - op.radius_start_scale) * t);
					}
					break;
				case "Color Fade":
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const f = d[o + AGE] / d[o + LIFE];
						if (f < op.fade_start_time) continue;
						let t = clamp01((f - op.fade_start_time) / Math.max(op.fade_end_time - op.fade_start_time, 1e-4));
						if (op.ease_in_and_out) t = smooth(t);
						for (let k = 0; k < 3; k++) d[o + C + k] = d[o + C0 + k] + (op.color_fade[k] / 255 - d[o + C0 + k]) * t;
					}
					break;
				case "Rotation Spin Roll":
					for (let i = 0; i < this.count; i++) d[i * N + ROT] += (op.spin_rate_degrees ?? 0) * D2R * DT;
					break;
				case "Rotation Basic":
					for (let i = 0; i < this.count; i++) d[i * N + ROT] += d[i * N + RSPD] * DT;
					break;
				case "Oscillate Scalar":
				case "Oscillate Vector": {
					const vec = op.fn === "Oscillate Vector";
					const field = op["oscillation field"];
					const mult = op["oscillation multiplier"] ?? 2, phase = op["oscillation start phase"] ?? 0.5;
					const r0 = op["oscillation rate min"], r1 = op["oscillation rate max"];
					const f0 = op["oscillation frequency min"], f1 = op["oscillation frequency max"];
					for (let i = 0; i < this.count; i++) {
						const o = i * N;
						const t = op["proportional 0/1"] === false ? d[o + AGE] : d[o + AGE] / d[o + LIFE];
						for (let k = 0; k < (vec ? 3 : 1); k++) {
							const rate = vec ? r0[k] + d[o + S3] * (r1[k] - r0[k]) : r0 + d[o + S3] * (r1 - r0);
							const freq = vec ? f0[k] + d[o + S4] * (f1[k] - f0[k]) : f0 + d[o + S4] * (f1 - f0);
							const add = rate * Math.sin(Math.PI * (mult * freq * t + phase)) * DT;
							if (vec && field === 0) {
								d[o + PX + k] += add; d[o + QX + k] += add;
							} else if (vec && field === 6) {
								d[o + C0 + k] = clamp01(d[o + C0 + k] + add / 255); d[o + C + k] = d[o + C0 + k];
							} else if (!vec && field === 3) {
								d[o + R0] = Math.max(0, d[o + R0] + add); d[o + R] = Math.max(0, d[o + R] + add);
							} else if (!vec && field === 4) d[o + ROT] += add * D2R;
							else if (!vec && (field === 7 || field === 16)) {
								d[o + A0] = clamp01(d[o + A0] + add); if (!this.hasAlphaFade) d[o + A] = d[o + A0];
							}
						}
					}
					break;
				}
				case "Set child control points from particle positions": {
					const first = op["First control point to set"] ?? 0, n = op["# of control points to set"] ?? 1, from = op["first particle to copy"] ?? 0;
					for (const kid of this.kids) {
						for (let i = 0; i < n; i++) {
							const p = from + i;
							if (p < this.count) kid.over[first + i] = [d[p * N + PX], d[p * N + PY], d[p * N + PZ]];
						}
					}
					break;
				}
				default:
			}
		}
		if (this.decays) {
			for (let i = this.count - 1; i >= 0; i--) if (d[i * N + AGE] >= d[i * N + LIFE]) this.kill(i);
		}
		for (const kid of this.kids) {
			kid.cps = this.cps.slice();
			for (const k of Object.keys(kid.over)) kid.cps[k] = kid.over[k];
			if (this.time >= kid.delay) kid.step();
		}
	}

	upload(origin) {
		for (const kid of this.kids) kid.upload(origin);
		if (!this.mesh) return;
		const d = this.data;
		const sheet = this.mat.sheet;
		const r = this.renderer;
		const fit = r.animation_fit_lifetime, rate = r["animation rate"] ?? 0, fps = r["use animation rate as FPS"];
		for (let i = 0; i < this.count; i++) {
			const o = i * N;
			// game (x forward, y left, z up) -> viewer (x, y up, z forward)
			this.aPos.setXYZ(i, origin.x + d[o + PY] * SCALE, origin.y + d[o + PZ] * SCALE, origin.z + d[o + PX] * SCALE);
			this.aColor.setXYZW(i, d[o + C], d[o + C + 1], d[o + C + 2], clamp01(d[o + A]));
			this.aMisc.setXYZ(i, d[o + R] * SCALE, d[o + ROT], d[o + FLIP]);
			const seq = sheet?.[d[o + SEQ]] ?? sheet?.[0];
			if (seq?.frames.length) {
				const n = seq.frames.length;
				const f = fit ? Math.min(n - 1, Math.floor((d[o + AGE] / d[o + LIFE]) * n)) : Math.floor(d[o + AGE] * rate * (fps ? 1 : n)) % n;
				const uv = seq.frames[f];
				this.aUv.setXYZW(i, uv[0], uv[1], uv[2], uv[3]);
			} else this.aUv.setXYZW(i, 0, 0, 1, 1);
		}
		this.mesh.geometry.instanceCount = this.count;
		this.aPos.needsUpdate = this.aColor.needsUpdate = this.aMisc.needsUpdate = this.aUv.needsUpdate = true;
	}
}
