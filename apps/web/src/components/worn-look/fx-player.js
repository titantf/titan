// biome-ignore-all lint: Engineering's particle simulation (hype-avatar spike, fx.js), carried over as it is so its numbers stay the same as the test viewer's; it gets the repo's style when it moves into the asset tool's package.
// biome-ignore-all format: as above.
// biome-ignore-all assist: as above.
// Web player for the game's own particle definitions (exported by the asset tool as fx/<id>.json + sprite PNGs).
// It simulates in the game's units and axes (Z up), relative to control point 0, and draws instanced sprites.
// Unknown blocks are skipped, never guessed. Loaded only for a look that wears an unusual effect (engine.ts).
// Types: fx-player.d.ts. One particle system is fx-system.js; units, record layout, helpers and shaders are fx-shared.js.
import * as THREE from "three";
import { DT, rng } from "./fx-shared.js";
import { Sys } from "./fx-system.js";

export class Effect {
	// data: one fx/<id>.json; textures: { materialKey: THREE.Texture }; anchor: the bone the effect follows
	constructor(data, textures, scene, anchor, { seed = 7, offset = [0, 0, 0] } = {}) {
		this.data = data;
		this.textures = textures;
		this.anchor = anchor;
		this.offset = offset;
		this.rnd = rng(seed);
		this.basis = [1, 0, 0, 0, 1, 0, 0, 0, 1];
		this.group = new THREE.Group();
		scene.add(this.group);
		this.all = data.systems.map((def, i) => new Sys(this, def, i));
		for (const s of this.all) {
			for (const c of s.def.children) {
				const kid = this.all[c.i];
				if (!kid || kid.parent) continue;
				kid.parent = s;
				kid.delay = c.delay ?? 0;
				kid.over = {};
				s.kids.push(kid);
			}
		}
		this.root = this.all[0];
		this.simTime = 0;
		this.origin = new THREE.Vector3();
		this.m = new THREE.Matrix4();
	}

	get particles() {
		return this.all.reduce((n, s) => n + s.count, 0);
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
		let steps = Math.min(Math.round((t - this.simTime) / DT), 60 * 12);
		if (steps < 0) steps = 0;
		for (let i = 0; i < steps; i++) this.root.step();
		this.simTime += steps * DT;
		this.origin.setFromMatrixPosition(this.anchor.matrixWorld);
		this.origin.x += this.offset[0]; this.origin.y += this.offset[1]; this.origin.z += this.offset[2];
		this.root.upload(this.origin);
	}
}

export async function loadEffect(base, id, scene, anchor, options) {
	const response = await fetch(`${base}fx/${id}.json`);
	if (!response.ok) throw new Error(`effect ${id}: ${response.status}`);
	const data = await response.json();
	const loader = new THREE.TextureLoader();
	const textures = {};
	await Promise.all(
		Object.entries(data.materials).map(async ([key, m]) => {
			const t = await loader.loadAsync(base + m.png);
			t.flipY = false;
			t.colorSpace = THREE.SRGBColorSpace;
			t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
			t.needsUpdate = true;
			textures[key] = t;
		})
	);
	return new Effect(data, textures, scene, anchor, options);
}
