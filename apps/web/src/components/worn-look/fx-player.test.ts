import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
	type BufferGeometry,
	Loader,
	Matrix4,
	type Mesh,
	Object3D,
	Scene,
	type ShaderMaterial,
	Texture,
	Vector3,
} from "three";

import {
	Effect,
	type EffectOptions,
	loadEffect,
} from "@/components/worn-look/fx-player";

/** One game unit in metres (fx-shared.js). */
const UNIT = 0.0254;

/** One sprite, 5 units large, 10 units in front of the head. */
const ONE_SPRITE = {
	materials: { spark: { additive: false } },
	systems: [
		{
			children: [],
			constraints: [],
			emitters: [],
			forces: [],
			initial: 1,
			initializers: [
				{
					fn: "Position Within Box Random",
					max: [10, 0, 0],
					min: [10, 0, 0],
				},
			],
			material: "spark",
			operators: [],
			radius: 5,
			renderers: [{ fn: "render_animated_sprites" }],
		},
	],
};

/** Where its sprite is drawn in front of a head at the origin, and how
 * large, in metres. */
function drawn(options?: EffectOptions) {
	const scene = new Scene();
	const effect = new Effect(
		ONE_SPRITE,
		{ spark: new Texture() },
		scene,
		new Object3D(),
		options
	);
	effect.update(1 / 30);
	expect(effect.particles).toBe(1);
	const { geometry } = effect.group.children[0] as Mesh<BufferGeometry>;
	return {
		away: geometry.getAttribute("iPos").getZ(0),
		size: geometry.getAttribute("iMisc").getX(0),
	};
}

describe("the unusual effect player", () => {
	test("draws at the game's own size", () => {
		const { away, size } = drawn();
		expect(away).toBeCloseTo(10 * UNIT, 5);
		expect(size).toBeCloseTo(5 * UNIT, 5);
	});

	test("shrinks the whole effect with the figure it plays on", () => {
		const { away, size } = drawn({ scale: 0.5 });
		expect(away).toBeCloseTo(5 * UNIT, 5);
		expect(size).toBeCloseTo(2.5 * UNIT, 5);
	});
});

type Block = Record<string, unknown> & { fn: string };

/** One system on its own, each part empty unless given. */
function system(parts: Record<string, unknown>) {
	return {
		children: [],
		constraints: [],
		emitters: [],
		forces: [],
		initial: 1,
		initializers: [],
		material: "spark",
		operators: [],
		renderers: [{ fn: "render_animated_sprites" }],
		...parts,
	};
}

const FALLS: Block = { fn: "Movement Basic", gravity: [0, 0, -600] };
const at = (x: number, y: number, z: number): Block => ({
	fn: "Position Within Box Random",
	max: [x, y, z],
	min: [x, y, z],
});
const LASTS: Block = {
	fn: "Lifetime Random",
	lifetime_max: 60,
	lifetime_min: 60,
};

/** A figure's feet: the game's axes, as engine-effects.ts places them. */
function feet(): Object3D {
	const point = new Object3D();
	point.quaternion.setFromRotationMatrix(
		new Matrix4().makeBasis(
			new Vector3(0, 0, 1),
			new Vector3(1, 0, 0),
			new Vector3(0, 1, 0)
		)
	);
	return point;
}

/** Plays the systems for some seconds; the mesh of each renderer. */
function played(
	systems: object[],
	seconds: number,
	options?: EffectOptions
): { effect: Effect; meshes: Mesh<BufferGeometry>[] } {
	const effect = new Effect(
		{ materials: { spark: { additive: false, h: 100 } }, systems },
		{ spark: new Texture() },
		new Scene(),
		feet(),
		options
	);
	effect.update(seconds);
	return {
		effect,
		meshes: effect.group.children as Mesh<BufferGeometry>[],
	};
}

/** The height of the first particle, in game units. */
const height = (mesh: Mesh<BufferGeometry> | undefined) =>
	(mesh?.geometry.getAttribute("iPos").getY(0) ?? Number.NaN) / UNIT;

describe("a sprite sheet", () => {
	test("whose first sequence is empty draws one frame, not the whole sheet", () => {
		const effect = new Effect(
			{
				...ONE_SPRITE,
				materials: {
					spark: {
						additive: false,
						sheet: [null, { frames: [[0.25, 0.5, 0.5, 0.75]] }],
					},
				},
			},
			{ spark: new Texture() },
			new Scene(),
			new Object3D()
		);
		effect.update(1 / 30);
		const { geometry } = effect.group.children[0] as Mesh<BufferGeometry>;
		const uv = geometry.getAttribute("iUv");
		expect([uv.getX(0), uv.getY(0), uv.getZ(0), uv.getW(0)]).toEqual([
			0.25, 0.5, 0.5, 0.75,
		]);
	});
});

describe("the brightness of an effect", () => {
	/** What its sprite is multiplied with, for a material of the game. */
	const gain = (material: Record<string, unknown>) => {
		const effect = new Effect(
			{ ...ONE_SPRITE, materials: { spark: material } },
			{ spark: new Texture() },
			new Scene(),
			new Object3D()
		);
		const { material: drawnWith } = effect.group.children[0] as Mesh<
			BufferGeometry,
			ShaderMaterial
		>;
		return drawnWith.uniforms.gain?.value;
	};

	test("is the game's, also when it covers what is behind it", () => {
		const fire = { overbright: 5, shader: "spritecard" };
		expect(gain({ ...fire, additive: false })).toBe(5);
		expect(gain({ ...fire, additive: true })).toBe(5);
		expect(gain({ ...fire, additive: false, overbright: 0 })).toBe(1);
	});

	test("is plain for the shaders that never read it", () => {
		const beam = { additive: true, overbright: 15, shader: "sprite" };
		expect(gain(beam)).toBe(1);
	});
});

describe("the parts of a respawn effect", () => {
	const dropped = system({
		constraints: [
			{ "amount of bounce": 0, fn: "Collision via traces", "radius scale": 1 },
		],
		initializers: [LASTS, at(0, 0, 50)],
		operators: [FALLS],
		radius: 2,
	});

	test("a particle lands on the ground under a figure", () => {
		const { meshes } = played([dropped], 2, { body: [] });
		expect(height(meshes[0])).toBeCloseTo(2, 1);
	});

	test("away from the ground it falls on", () => {
		const { meshes } = played([dropped], 2);
		expect(height(meshes[0])).toBeLessThan(-100);
	});

	test("a trail points back along the way it came", () => {
		const { meshes } = played(
			[
				system({
					initializers: [LASTS],
					operators: [FALLS],
					radius: 1,
					renderers: [
						{ fn: "render_sprite_trail", "max length": 30, "min length": 0 },
					],
				}),
			],
			1
		);
		const back = meshes[0]?.geometry.getAttribute("iDir");
		expect(back?.getY(0)).toBeCloseTo(30 * UNIT, 4);
		expect(back?.getX(0)).toBeCloseTo(0, 6);
	});

	test("a rope is one ribbon through all its particles", () => {
		const { effect, meshes } = played(
			[
				system({
					emitters: [{ emission_rate: 10, fn: "emit_continuously" }],
					initial: 0,
					initializers: [LASTS, { ...at(0, 0, 0), max: [50, 50, 50] }],
					radius: 5,
					renderers: [{ fn: "render_rope", subdivision_count: 3 }],
				}),
			],
			1
		);
		const stretches = (effect.particles - 1) * 4;
		expect(effect.particles).toBeGreaterThan(5);
		expect(meshes[0]?.geometry.drawRange.count).toBe(stretches * 6);
		const { array } = meshes[0]?.geometry.getAttribute("position") ?? {
			array: [Number.NaN],
		};
		expect(Array.from(array).every(Number.isFinite)).toBe(true);
		// as wide as the particle's radius in the game: half of it to a side
		const half = meshes[0]?.geometry.getAttribute("iMisc").getX(0);
		expect(half).toBeCloseTo(2.5 * UNIT, 4);
	});

	test("each renderer of a system draws it", () => {
		const { meshes } = played(
			[
				system({
					renderers: [
						{ fn: "render_animated_sprites" },
						{ fn: "render_sprite_trail" },
					],
				}),
			],
			0.1
		);
		expect(meshes.length).toBe(2);
	});

	test("a killstreaker takes its colour from the sheen", () => {
		const coloured = system({
			initializers: [
				LASTS,
				{
					fn: "Remap Control Point to Vector",
					"input control point number": 9,
					"output field": 6,
				},
			],
		});
		const colour = (options?: EffectOptions) => {
			const [mesh] = played([coloured], 0.1, options).meshes;
			const found = mesh?.geometry.getAttribute("iColor");
			return [found?.getX(0), found?.getY(0), found?.getZ(0)];
		};
		expect(colour({ colour: [0.25, 0.5, 1] })).toEqual([0.25, 0.5, 1]);
		// An effect with no colour of its own keeps the system's.
		expect(colour()).toEqual([1, 1, 1]);
	});

	test("a size from the noise field stays in the game's range", () => {
		const { meshes } = played(
			[
				system({
					initializers: [
						LASTS,
						{
							fn: "Remap Noise to Scalar",
							"output field": 3,
							"output maximum": 3,
							"output minimum": 2,
						},
					],
					radius: 50,
				}),
			],
			0.1
		);
		const size = meshes[0]?.geometry.getAttribute("iMisc").getX(0) ?? 0;
		expect(size / UNIT).toBeGreaterThan(1.99);
		expect(size / UNIT).toBeLessThan(3.01);
	});

	test("a particle starts where its control point was put", () => {
		const { meshes } = played(
			[
				system({
					initializers: [
						LASTS,
						{
							"control point number": 1,
							fn: "Position Within Box Random",
							max: [0, 0, 0],
							min: [0, 0, 0],
						},
					],
					operators: [
						{
							"First Control Point Location": [0, 0, 40],
							"First Control Point Number": 1,
							fn: "Set Control Point Positions",
						},
					],
				}),
			],
			0.1
		);
		expect(height(meshes[0])).toBeCloseTo(40, 3);
	});

	test("what crosses the plane is gone", () => {
		const { effect } = played(
			[
				system({
					initializers: [LASTS],
					operators: [
						FALLS,
						{
							"Cull plane offset": 20,
							"Plane Normal": [0, 0, 1],
							fn: "Cull when crossing plane",
						},
					],
				}),
			],
			2
		);
		expect(effect.particles).toBe(0);
	});
});

test("an effect that bursts once starts again after the game's own pause", () => {
	const burst = system({
		initializers: [{ ...LASTS, lifetime_max: 0.5, lifetime_min: 0.5 }],
		operators: [{ fn: "Lifespan Decay" }],
	});
	const left = (seconds: number, attach?: object) => {
		const effect = new Effect(
			{ attach, materials: { spark: { additive: false } }, systems: [burst] },
			{ spark: new Texture() },
			new Scene(),
			feet()
		);
		effect.update(seconds);
		return effect.particles;
	};
	expect(left(0.2)).toBe(1);
	expect(left(1.2)).toBe(0);
	expect(left(0.8, { refire_time: 1 })).toBe(0);
	expect(left(1.2, { refire_time: 1 })).toBe(1);
});

describe("the sprites of an effect (#1459)", () => {
	const BASE = "/assets/tf2/fx-all/";
	const PNG = `${BASE}fx/tex/fire_left _blank.png`;
	const WEBP = `${BASE}fx/tex/fire_left _blank.webp`;
	const spies: { mockRestore: () => void }[] = [];
	afterEach(() => {
		for (const spy of spies.splice(0)) {
			spy.mockRestore();
		}
	});

	/** Loads an effect whose sprite files `missing` fail; the files it asks for. */
	async function load(...missing: string[]) {
		const urls: string[] = [];
		const data = {
			...ONE_SPRITE,
			materials: { spark: { png: PNG.slice(BASE.length) } },
		};
		spies.push(
			spyOn(globalThis, "fetch").mockResolvedValue(Response.json(data)),
			spyOn(Loader.prototype, "loadAsync").mockImplementation((url) => {
				urls.push(String(url));
				return missing.includes(String(url))
					? Promise.reject(new Error("missing"))
					: Promise.resolve(new Texture());
			})
		);
		const loaded = await loadEffect(BASE, 1, new Scene(), new Object3D()).then(
			() => true,
			() => false
		);
		return { loaded, urls };
	}

	test("load as the WebP next to the PNG, and nothing else", async () => {
		expect(await load()).toEqual({ loaded: true, urls: [WEBP] });
	});

	test("load as the PNG when the WebP fails", async () => {
		expect(await load(WEBP)).toEqual({ loaded: true, urls: [WEBP, PNG] });
	});

	test("without both the effect fails, as before", async () => {
		expect(await load(WEBP, PNG)).toEqual({ loaded: false, urls: [WEBP, PNG] });
	});

	test("wait while the player goes to another page (#4584)", async () => {
		const page = globalThis as unknown as Record<string, unknown>;
		const before = {
			document: page.document,
			MutationObserver: page.MutationObserver,
		};
		let leaving = true;
		let arrive: () => void = () => undefined;
		page.document = { documentElement: { hasAttribute: () => leaving } };
		page.MutationObserver = class {
			readonly #tell: () => void;
			constructor(tell: () => void) {
				this.#tell = tell;
			}
			disconnect() {
				arrive = () => undefined;
			}
			observe() {
				arrive = this.#tell;
			}
		};
		try {
			const loading = load();
			await new Promise((resolve) => {
				setTimeout(resolve, 10);
			});
			expect(globalThis.fetch).not.toHaveBeenCalled();
			leaving = false;
			arrive();
			expect(await loading).toEqual({ loaded: true, urls: [WEBP] });
		} finally {
			Object.assign(page, before);
		}
	});
});
