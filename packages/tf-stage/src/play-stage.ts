// A stage a game drives frame by frame: a real TF2 map with its sky and
// light, real mercs whose clip can change at any moment (a jump, a landing,
// a cheer), and real props (crates, cash, medkits) as clones of their GLBs.
// The game owns the clock and the camera; the stage loads and draws.
//
// A map change never holds a frame up: the next map is stood up hidden
// behind the one on show (`prepareMap`), its textures decoded off the main
// thread as it loads, its shaders compiled, its textures sent to the GPU one
// an idle slice and its meshes a few a frame (first-draws.ts), so `showMap`
// only flips which one is drawn, and the map before is freed in idle slices.

import type * as Three from "three";

import { itemModelUrl } from "./assets";
import { promiseCache } from "./cache";
import { createClipLibrary } from "./clips";
import { createFirstDraws } from "./first-draws";
import { runInSlices } from "./idle";
import { createMapBacks, type MapBacks } from "./map-backs";
import { createMapSet, type MapSet } from "./map-set";
import { fetchMaps, type MapInfo, mapUrl } from "./maps";
import { paintItem, tameMetal } from "./materials";
import { createPlayMerc, type PlayMerc, type PlayMercSpec } from "./play-merc";
import { shadowTexture } from "./room";
import { createStageCore } from "./stage-core";
import {
	disposeTree,
	drawnBounds,
	eachMesh,
	materialsOf,
	texturesOf,
} from "./tree";

export type { MercReach, PlayMerc, PlayMercSpec } from "./play-merc";

/** Where on a map the stage's origin goes: one of the map's own spots, or
 * any point of it (GLB space) with the way the stage's front (+z) looks. */
export type PlayPlace =
	| { id: string; spot: string }
	| {
			id: string;
			stand: { facing: number; position: [number, number, number] };
	  };

type At = readonly [number, number, number];

const OWN_SPOT = "play";
/** A mesh this thin (metres) is a flat sheet, such as a water surface. */
const FLAT = 0.02;
const WATER = /^water_/iu;
/** Textures decoded at once before their uploads, so a map's decoded
 * pixels never all wait in memory together (for textures that came as
 * <img>; stage-core.ts decodes a map's as it loads where it can). */
const DECODE_BATCH = 8;
/** Milliseconds of the first map's light baked at a stretch: nothing 3D
 * shows behind the loading bar, so it runs in longer slices than the
 * stage's own. */
const FIRST_BAKE_MS = 20;

export interface PlayStage {
	camera: Three.PerspectiveCamera;
	dispose: () => void;
	/** Draws a frame, moving every merc's clip on by `dt` seconds. */
	frame: (dt: number) => void;
	/** The group of the map on show, or null: a game may hide it. */
	liveMap: () => Three.Group | null;
	/** The maps this site has, from the assets' index. */
	maps: () => Promise<MapInfo[]>;
	/** A real merc, in his team's skin and stock loadout. */
	merc: (spec: PlayMercSpec) => Promise<PlayMerc>;
	/** Stands a map up hidden, ready for `showMap` with the same place and
	 * `at`: loaded, placed, its shaders compiled, its textures and (behind a
	 * map on show) its meshes on the GPU. Resolves once it is ready; answers
	 * a problem or null. */
	prepareMap: (
		where: PlayPlace,
		at?: At,
		onProgress?: (done: number) => void
	) => Promise<string | null>;
	/** A clone of a prop's model (a path under models/), standing with its
	 * lowest point on its origin, centred, and its size in metres. */
	prop: (
		model: string
	) => Promise<{ object: Three.Object3D; size: Three.Vector3 }>;
	/** Lights the mercs with the map's own light where they stand (stage
	 * space): TF2's light there, and the sun only if it reaches them. Give
	 * how much of the sun reaches them (0 to 1) when the game knows it;
	 * else it is looked up through the whole map, so call it when they have
	 * moved, not every frame. */
	relight: (feet: At, sunReaches?: number) => void;
	renderer: Three.WebGLRenderer;
	/** Sets the drawing size in CSS pixels. */
	resize: (width: number, height: number) => void;
	scene: Three.Scene;
	/** Stands a map so the place is at `at` (stage space), with its sky; the
	 * game lights it with `relight` once it shows. Null takes the map away. A map made ready by `prepareMap` is
	 * swapped in at once; any other is made ready first while the map
	 * before stays up, so the swap is one frame. Answers a problem or null:
	 * with a problem the map before stays up, and the next call for the same
	 * place loads it again. */
	showMap: (
		where: PlayPlace | null,
		at?: At,
		onProgress?: (done: number) => void
	) => Promise<string | null>;
	THREE: typeof Three;
	/** Fetches a map's file ahead of time, so `showMap` finds it at hand. */
	warmMap: (id: string) => void;
}

/** The key of a place and `at`, to tell whether a ready map is the one asked. */
function placeKey(where: PlayPlace, at: At): string {
	return JSON.stringify([where, at]);
}

export async function createPlayStage(
	canvas: HTMLCanvasElement,
	options: {
		assetBase?: string;
		fov?: number;
		/** The camera goes high over the map (map-backs.ts). */
		fromAbove?: boolean;
	} = {}
): Promise<PlayStage> {
	const core = await createStageCore(canvas, options.fov ?? 32, {
		assetBase: options.assetBase,
		light: "map",
	});
	const { base, camera, kit, renderer, scene } = core;
	const { THREE } = kit;
	camera.far = 600;
	camera.updateProjectionMatrix();
	const library = createClipLibrary(base, core.load, core.classModel);
	// Two sets: the map on show and the one being stood up behind it.
	const mapSets = [
		createMapSet(kit, scene, core.loadMap, base),
		createMapSet(kit, scene, core.loadMap, base),
	] as const;
	let live: 0 | 1 = 0;
	/** The place the hidden set holds, once it is ready to show. */
	let ready: string | null = null;
	let liveKey: string | null = null;
	let prepToken = 0;
	let pending: { key: string; work: Promise<string | null> } | null = null;
	const warmed = new Set<string>();
	const firstDraws = createFirstDraws(THREE, scene);
	const mapBacks = new WeakMap<Three.Group, MapBacks>();
	const blob = shadowTexture(THREE);
	const tickers = new Set<{ tick: (dt: number) => void }>();
	const props = promiseCache((model) => core.load(itemModelUrl(base, model)));
	let mapList: Promise<MapInfo[]> | null = null;
	const maps = () => {
		mapList ??= fetchMaps(base).catch(() => {
			// Not here now: the next caller asks again.
			mapList = null;
			return [];
		});
		return mapList;
	};
	const mercDeps = {
		base,
		core,
		kit,
		library,
		shadowTexture: blob,
		tickers,
	};

	async function prop(model: string) {
		const gltf = await props.get(model);
		const object = gltf.scene.clone(true);
		paintItem(THREE, object, undefined);
		tameMetal(object);
		object.updateMatrixWorld(true);
		const bounds = new THREE.Box3();
		eachMesh(object, (mesh) => {
			bounds.union(drawnBounds(THREE, mesh));
		});
		const size = bounds.getSize(new THREE.Vector3());
		const centre = bounds.getCenter(new THREE.Vector3());
		const holder = new THREE.Group();
		object.position.set(-centre.x, -bounds.min.y, -centre.z);
		holder.add(object);
		return { object: holder, size };
	}

	/** Hides the underside of a map's water: a second sheet at the water's
	 * height that TF2 draws only from below, and that comes out of the
	 * conversion as a blank white plane over the water. */
	function calmWater(map: Three.Object3D) {
		const sheets: { box: Three.Box3; mesh: Three.Mesh; water: boolean }[] = [];
		eachMesh(map, (mesh) => {
			const box = new THREE.Box3().setFromObject(mesh);
			if (box.max.y - box.min.y < FLAT) {
				const [material] = materialsOf(mesh);
				sheets.push({ box, mesh, water: WATER.test(material?.name ?? "") });
			}
		});
		for (const sheet of sheets) {
			const under = sheets.some(
				(other) =>
					other.water &&
					Math.abs(other.box.min.y - sheet.box.min.y) < FLAT &&
					other.box.intersectsBox(sheet.box)
			);
			if (under && !sheet.water) {
				sheet.mesh.visible = false;
			}
		}
	}

	/** Stands the backs of a hidden map's walls, in idle time. */
	async function standBacks(map: Three.Group) {
		const [root] = map.children;
		if (options.fromAbove && root) {
			const backs = createMapBacks(THREE, root);
			const budget = mapSets[live].group ? undefined : FIRST_BAKE_MS;
			await runInSlices(backs.jobs, undefined, budget);
			mapBacks.set(map, backs);
		}
	}

	/** The maps list with the place's own stand added as a spot of its map. */
	function placed(where: PlayPlace, list: MapInfo[]) {
		if ("spot" in where) {
			return { list, map: where };
		}
		const own = { ...where.stand, id: OWN_SPOT, name: OWN_SPOT };
		return {
			list: list.map((info) =>
				info.id === where.id ? { ...info, spots: [...info.spots, own] } : info
			),
			map: { id: where.id, spot: OWN_SPOT },
		};
	}

	function skyFrom(set: MapSet) {
		scene.background = set.sky?.texture ?? null;
		if (set.sky) {
			scene.backgroundRotation.set(0, set.sky.yaw, 0);
		}
	}

	function relight(feet: At, sunReaches?: number) {
		core.lighting.setMap(mapSets[live].lightAt(feet, sunReaches));
	}

	/** Decodes a texture's <img> into a bitmap ahead of its upload. A map's
	 * textures load as bitmaps where the browser can (stage-core.ts); one
	 * that came as an <img> would decode inside the frame that first sends
	 * it to the GPU: 50 to 100 ms a texture. */
	async function predecode(texture: Three.Texture) {
		const image: unknown = texture.image;
		if (
			typeof HTMLImageElement === "undefined" ||
			!(image instanceof HTMLImageElement)
		) {
			return;
		}
		try {
			texture.image = await createImageBitmap(image, {
				colorSpaceConversion:
					texture.colorSpace === THREE.NoColorSpace ? "none" : "default",
				imageOrientation: texture.flipY ? "flipY" : "none",
				premultiplyAlpha: texture.premultiplyAlpha ? "premultiply" : "none",
			});
			texture.flipY = false;
			texture.needsUpdate = true;
		} catch {
			// The <img> stays and uploads as it is.
		}
	}

	/** Compiles a hidden map's shaders (in parallel where the browser can)
	 * and sends its textures and sky to the GPU a slice at a time. Behind a
	 * map on show it is one an idle slice: much of an upload's time is not
	 * in the call (the GPU takes the pixels in after it), so a slice's
	 * budget cannot tell how many fit, and one a slice keeps each frame to
	 * one texture. Its meshes follow, a few in each frame the game draws.
	 * With no map on show (behind the loading bar) a slice takes as many
	 * textures as its budget allows, and the meshes go with the first frame. */
	async function warmUp(set: MapSet) {
		const behind = mapSets[live].group !== null;
		const most = behind ? 1 : Number.POSITIVE_INFINITY;
		const { group } = set;
		if (!group) {
			return;
		}
		await renderer.compileAsync(group, camera, scene);
		// A shader's first use asks the GPU about it, and that waits for all the
		// GPU still has to draw: asked for every shader at once, it is one wait.
		await runInSlices([
			() => {
				for (const program of renderer.info.programs ?? []) {
					program.getUniforms();
				}
			},
		]);
		const textures: Three.Texture[] = texturesOf(THREE, group);
		if (set.sky) {
			textures.push(set.sky.texture);
		}
		for (let at = 0; at < textures.length; at += DECODE_BATCH) {
			const batch = textures.slice(at, at + DECODE_BATCH);
			// biome-ignore lint/performance/noAwaitInLoops: one batch at a time is the point, so no frame decodes or uploads more than a batch
			await Promise.all(batch.map(predecode));
			await runInSlices(
				batch.map((texture) => () => renderer.initTexture(texture)),
				most
			);
		}
		// Not when another map took its place meanwhile: this one is freed.
		if (behind && set.group === group) {
			await firstDraws.run(group);
		}
	}

	/** Stands a map in the hidden set at `at`, placed and warmed up. */
	async function standHidden(
		where: PlayPlace,
		at: At,
		onProgress?: (done: number) => void
	): Promise<string | null> {
		const set = mapSets[(1 - live) as 0 | 1];
		firstDraws.stop();
		const target = placed(where, await maps());
		const problem = await set.show(target.map, target.list, onProgress, {
			hidden: true,
			...(mapSets[live].group ? {} : { bakeMs: FIRST_BAKE_MS }),
		});
		const { group } = set;
		if (group) {
			group.visible = false;
			group.position.add(new THREE.Vector3(...at));
			group.updateMatrixWorld(true);
			calmWater(group);
			await standBacks(group);
			// Not when another map took its place meanwhile: this one is freed.
			if (set.group === group) {
				await warmUp(set);
			}
		}
		return problem;
	}

	function prepareMap(
		where: PlayPlace,
		at: At = [0, 0, 0],
		onProgress?: (done: number) => void
	): Promise<string | null> {
		const key = placeKey(where, at);
		if (ready === key) {
			onProgress?.(1);
			return Promise.resolve(null);
		}
		if (pending?.key === key) {
			return pending.work;
		}
		prepToken += 1;
		const mine = prepToken;
		ready = null;
		const work = standHidden(where, at, onProgress)
			.then((problem) => {
				if (mine === prepToken && !problem) {
					ready = key;
				}
				return problem;
			})
			.finally(() => {
				if (mine === prepToken) {
					pending = null;
				}
			});
		pending = { key, work };
		return work;
	}

	/** Moves the map on show to another stand of the same map (no load). */
	async function restand(where: PlayPlace, at: At) {
		const set = mapSets[live];
		const target = placed(where, await maps());
		await set.show(target.map, target.list);
		const { group } = set;
		if (group) {
			group.position.add(new THREE.Vector3(...at));
			group.updateMatrixWorld(true);
		}
		liveKey = placeKey(where, at);
	}

	async function showMap(
		where: PlayPlace | null,
		at: At = [0, 0, 0],
		onProgress?: (done: number) => void
	) {
		if (!where) {
			prepToken += 1;
			ready = null;
			pending = null;
			liveKey = null;
			firstDraws.stop();
			await Promise.all(mapSets.map((set) => set.show(null, [])));
			skyFrom(mapSets[live]);
			return null;
		}
		const key = placeKey(where, at);
		if (key === liveKey) {
			return null;
		}
		const liveGroup = mapSets[live].group;
		if (ready !== key && liveGroup?.name === `map:${where.id}`) {
			await restand(where, at);
			return null;
		}
		const problem = await prepareMap(where, at, onProgress);
		if (problem || ready !== key) {
			// It did not load, or another map was asked for meanwhile (that call
			// shows it): the map before stays up.
			return problem;
		}
		const next = (1 - live) as 0 | 1;
		// One frame: the new map shows and the old one goes together.
		const shown = mapSets[next].group;
		if (shown) {
			shown.visible = true;
		}
		mapSets[live].show(null, []).catch(() => undefined);
		live = next;
		ready = null;
		liveKey = key;
		skyFrom(mapSets[live]);
		return null;
	}

	function warmMap(id: string) {
		if (warmed.has(id)) {
			return;
		}
		warmed.add(id);
		maps()
			.then((list) => {
				const info = list.find((entry) => entry.id === id);
				return info ? fetch(mapUrl(base, info)) : null;
			})
			.then((answer) => answer?.arrayBuffer())
			.catch(() => warmed.delete(id));
	}

	return {
		camera,
		dispose() {
			tickers.clear();
			prepToken += 1;
			firstDraws.stop();
			for (const set of mapSets) {
				set.dispose();
			}
			for (const loading of props.pending()) {
				loading
					.then((gltf) => disposeTree(THREE, gltf.scene))
					.catch(() => undefined);
			}
			blob.dispose();
			core.dispose();
		},
		frame(dt) {
			for (const ticker of tickers) {
				ticker.tick(dt);
			}
			const { group } = mapSets[live];
			if (group) {
				mapBacks.get(group)?.follow(camera.position);
			}
			const drawn = firstDraws.next();
			renderer.render(scene, camera);
			drawn();
		},
		liveMap: () => mapSets[live].group,
		maps,
		merc: (spec) => createPlayMerc(mercDeps, spec),
		prepareMap,
		prop,
		relight,
		renderer,
		resize(width, height) {
			renderer.setSize(width, height, false);
			camera.aspect = width / Math.max(1, height);
			camera.updateProjectionMatrix();
		},
		scene,
		showMap,
		THREE,
		warmMap,
	};
}
