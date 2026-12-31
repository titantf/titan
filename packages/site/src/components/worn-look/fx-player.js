// biome-ignore-all lint: Engineering's particle simulation (hype-avatar spike, fx.js), carried over as it is so its numbers stay the same as the test viewer's; it gets the repo's style when it moves into the asset tool's package.
// biome-ignore-all format: as above.
// biome-ignore-all assist: as above.
// Web player for the game's own particle definitions (exported by the asset tool as fx/<id>.json + sprite PNGs).
// It simulates in the game's units and axes (Z up), relative to control point 0, and draws sprites, trails and ribbons.
// Unknown blocks are skipped, never guessed. Loaded only for a look that wears an unusual effect (engine.ts).
// Types: fx-player.d.ts. One particle system is fx-system.js, how it is drawn fx-draw.js; units, record layout, helpers and shaders are fx-shared.js.
import { untilStaying } from "@hype/tf-stage";
import * as THREE from "three";
import { DT, rng, SCALE } from "./fx-shared.js";
import { Sys } from "./fx-system.js";

export class Effect {
	// data: one fx/<id>.json; textures: { materialKey: THREE.Texture }; anchor: the bone the effect follows
	// body: the parts of the figure whose feet the effect stands at; there it also has the ground under it
	// colour: control point 9, 0 to 1, which a killstreaker takes its colour from
	constructor(data, textures, scene, anchor, { seed = 7, offset = [0, 0, 0], scale = 1, body = null, colour = null } = {}) {
		this.data = data;
		this.textures = textures;
		this.anchor = anchor;
		this.offset = offset;
		this.scale = scale; // of the figure it plays on: 1 is the game's own size
		this.rnd = rng(seed);
		this.body = body;
		this.colour = colour;
		this.ground = body !== null;
		this.parts = []; // of the body, in game units from the origin
		this.basis = [1, 0, 0, 0, 1, 0, 0, 0, 1];
		this.group = new THREE.Group();
		scene.add(this.group);
		this.all = [];
		// some taunt effects burst once and the game starts them again every few seconds; the last burst lives on meanwhile
		this.refire = Math.round(Number(data.attach?.refire_time ?? 0) / DT); // in steps, 0 for never
		this.roots = this.refire > 0 ? [this.build(), this.build()] : [this.build()];
		this.steps = 0;
		this.simTime = 0;
		this.stopped = false;
		this.origin = new THREE.Vector3();
		this.m = new THREE.Matrix4();
	}

	// the systems of the effect once, linked as parents and children; the first one runs the rest
	build() {
		const all = this.data.systems.map((def, i) => new Sys(this, def, i));
		for (const s of all) {
			for (const c of s.def.children) {
				const kid = all[c.i];
				if (!kid || kid.parent) continue;
				kid.parent = s;
				kid.delay = c.delay ?? 0;
				kid.over = {};
				s.kids.push(kid);
			}
		}
		this.all.push(...all);
		return all[0];
	}

	step() {
		const { refire, roots, steps } = this;
		if (refire > 0 && steps > 0 && steps % refire === 0) roots[(steps / refire) % 2].reset();
		roots[0].step();
		if (refire > 0 && steps >= refire) roots[1].step();
		this.steps++;
	}

	get particles() {
		return this.all.reduce((n, s) => n + s.count, 0);
	}

	// where the parts of the body are now
	placeBody() {
		const size = SCALE * this.scale;
		const at = (bone) => {
			bone.updateWorldMatrix(true, false);
			const v = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).sub(this.origin).divideScalar(size);
			return [v.z, v.x, v.y];
		};
		this.parts = (this.body ?? []).map(({ from, to, radius }) => ({ from: at(from), radius, to: at(to) }));
	}

	// a random place on the figure for a new particle; null when the effect plays on no figure
	onBody(k) {
		const { parts, rnd } = this;
		if (parts.length === 0) return null;
		const lean = k["direction bias"] ?? [0, 0, 0], grow = k["hitbox scale"] ?? 1;
		const tries = lean.some((v) => v !== 0) ? Math.max(1, (k["force to be inside model"] ?? 0) + 1) : 1;
		let best = null, most = -Infinity;
		for (let n = 0; n < tries; n++) {
			const { from, to, radius } = parts[Math.floor(rnd() * parts.length)];
			const t = rnd();
			const p = from.map((v, i) => v + (to[i] - v) * t + (rnd() * 2 - 1) * radius * grow);
			const score = rnd() * 72 + p[0] * lean[0] + p[1] * lean[1] + p[2] * lean[2];
			if (score > most) {
				most = score;
				best = p;
			}
		}
		return best;
	}

	// advance to time t (seconds); steps are fixed so a given t always gives the same picture
	update(t) {
		this.anchor.updateWorldMatrix(true, false);
		const e = this.anchor.matrixWorld.elements;
		for (let c = 0; c < 3; c++) {
			const x = e[c * 4], y = e[c * 4 + 1], z = e[c * 4 + 2];
			const l = Math.hypot(x, y, z) || 1;
			// viewer axes -> game axes
			this.basis[c * 3] = z / l; this.basis[c * 3 + 1] = x / l; this.basis[c * 3 + 2] = y / l;
		}
		this.origin.setFromMatrixPosition(this.anchor.matrixWorld);
		this.origin.x += this.offset[0]; this.origin.y += this.offset[1]; this.origin.z += this.offset[2];
		if (this.body) this.placeBody();
		let steps = Math.min(Math.round((t - this.simTime) / DT), 60 * 12);
		if (steps < 0) steps = 0;
		for (let i = 0; i < steps; i++) this.step();
		this.simTime += steps * DT;
		for (const root of this.roots) root.upload(this.origin);
	}
}

// a sprite sheet as the WebP without loss next to its PNG (#1459), or on any error the PNG itself
function loadSprite(loader, png) {
	return loader.loadAsync(png.replace(/\.png$/, ".webp")).catch(() => loader.loadAsync(png));
}

// waits while the player leaves the page: its files would hold up the next one (titan#4584)
export async function loadEffect(base, id, scene, anchor, options) {
	await untilStaying();
	const response = await fetch(`${base}fx/${id}.json`);
	if (!response.ok) throw new Error(`effect ${id}: ${response.status}`);
	const data = await response.json();
	await untilStaying();
	const loader = new THREE.TextureLoader();
	const textures = {};
	await Promise.all(
		Object.entries(data.materials).map(async ([key, m]) => {
			const t = await loadSprite(loader, base + m.png);
			t.flipY = false;
			t.colorSpace = THREE.SRGBColorSpace;
			t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
			t.needsUpdate = true;
			textures[key] = t;
		})
	);
	await untilStaying();
	return new Effect(data, textures, scene, anchor, options);
}
