// The TF2 map a scene stands in: its GLB loaded once per stage, placed so
// the scene's spot is the stage's origin and the spot's facing the stage's
// front (+z), with its sky, its light turned the same way, and its walkable
// floor for putting mercs down on. A map written with TF2's baked light
// draws in it (map-light.ts), and lights the mercs from the probes where
// they stand. Another spot of the same map moves the
// map, it does not load it again; another map frees the one before.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { Sky } from "./backdrop";
import { runInSlices } from "./idle";
import type { StageKit } from "./kit";
import type { MapLight } from "./lighting";
import { noInk } from "./look";
import type { MapLighting } from "./map-light";
import { lightMapInSlices } from "./map-light";
import type { MapProbes, Vec3 } from "./map-probes";
import { cubeToSh, probeAt, probesFromJson } from "./map-probes";
import type { MapInfo } from "./maps";
import { findSpot, mapFileUrl, mapUrl } from "./maps";
import type { SceneMap } from "./scene-schema";
import { disposalJobs, disposeTree, eachMesh, materialsOf } from "./tree";

/** A floor a merc can stand on: a face turned up at least this much. */
const WALKABLE = 0.6;
/** Heights over a merc's feet the sun is looked for from, in metres: his
 * middle and his head, so half in shade is half lit. */
const SUN_CHECKS = [0.9, 1.6] as const;
/** Farthest a wall can shade a merc from the sun, in metres. */
const SUN_REACH = 400;

/** An image decoded off the main thread, so sending it to the GPU later
 * costs no decode in a frame (an <img> decodes when it is first drawn). */
async function decoded(url: string): Promise<ImageBitmap> {
	const answer = await fetch(url);
	if (!answer.ok) {
		throw new Error(`${url} answered ${answer.status}`);
	}
	return createImageBitmap(await answer.blob(), {
		colorSpaceConversion: "none",
		imageOrientation: "none",
		premultiplyAlpha: "none",
	});
}

export interface MapSet {
	/** True while a map stands on the stage. */
	readonly active: boolean;
	/** How far from `from` towards `to` (stage space) the map's first
	 * surface is, or null when the way is clear or there is no map. */
	blocked: (from: Vec3, to: Vec3) => number | null;
	dispose: () => void;
	/** How far the map reaches from the stage's origin, in metres; 0 with
	 * no map. */
	readonly extent: number;
	/** The nearest walkable floor along the ray, in stage space, or null. */
	ground: (ray: Three.Raycaster) => [number, number, number] | null;
	/** The map's group on the stage, or null with no map. */
	readonly group: Three.Group | null;
	/** The map's light in stage space for mercs standing round `feet`
	 * (stage space), with TF2's own light there when the map has probes;
	 * null with no map. How much of the sun reaches them (0 to 1) is looked
	 * up through the map unless the caller already knows it. */
	lightAt: (feet: Vec3, sunReaches?: number) => MapLight | null;
	/** Stands the stage in this map at this spot, or in none; answers what
	 * went wrong (the map is then left out) or null. A hidden map stands
	 * but is not drawn until its group is shown. The map before is freed a
	 * slice at a time (idle.ts), so no frame waits on it. */
	show: (
		where: SceneMap | null,
		maps: readonly MapInfo[],
		onProgress?: (done: number) => void,
		options?: { hidden?: boolean }
	) => Promise<string | null>;
	/** The map's sky turned with it, or null. */
	readonly sky: Sky | null;
}

interface Shown {
	gltf: GLTF;
	group: Three.Group;
	id: string;
	info: MapInfo;
	lighting: MapLighting;
	probes: MapProbes | null;
	sky: Three.CubeTexture | null;
}

export function createMapSet(
	kit: StageKit,
	scene: Three.Scene,
	load: (
		url: string,
		onProgress?: (event: ProgressEvent) => void
	) => Promise<GLTF>,
	base: string
): MapSet {
	const { THREE } = kit;
	let shown: Shown | null = null;
	let yaw = 0;
	let extent = 0;
	let token = 0;

	function free() {
		if (!shown) {
			return;
		}
		const gone = shown;
		gone.group.removeFromParent();
		shown = null;
		extent = 0;
		runInSlices([
			...disposalJobs(THREE, gone.gltf.scene),
			() => gone.lighting.dispose(),
			() => gone.sky?.dispose(),
		]).catch(() => undefined);
	}

	async function loadMap(
		info: MapInfo,
		onProgress?: (done: number) => void
	): Promise<Shown> {
		const gltf = await load(mapUrl(base, info), (event) => {
			const total = event.total || info.bytes;
			if (total > 0) {
				onProgress?.(Math.min(1, event.loaded / total));
			}
		});
		eachMesh(gltf.scene, (mesh) => {
			for (const material of materialsOf(mesh)) {
				// No ink round the map's walls in the cel look.
				noInk(material);
			}
		});
		const [atlas, probes] = await Promise.all([
			loadAtlas(info),
			loadProbes(info),
		]);
		// Baked a slice at a time: a map stood up behind another holds no frame.
		const lighting = await lightMapInSlices(kit, gltf.scene, atlas, probes);
		const group = new THREE.Group();
		group.name = `map:${info.id}`;
		group.add(gltf.scene);
		const sky = info.sky
			? await Promise.all(
					info.sky.faces.map((face) => decoded(mapFileUrl(base, face)))
				)
					.then((faces) => {
						// Three draws decoded bitmaps as cube faces; its types only name <img>.
						const texture = new THREE.CubeTexture(
							faces as unknown as HTMLImageElement[]
						);
						texture.colorSpace = THREE.SRGBColorSpace;
						texture.needsUpdate = true;
						return texture;
					})
					.catch(() => null)
			: null;
		return { gltf, group, id: info.id, info, lighting, probes, sky };
	}

	/** The map's lightmap atlas, or null when it has none or it fails. */
	async function loadAtlas(info: MapInfo): Promise<Three.Texture | null> {
		if (!info.light) {
			return null;
		}
		try {
			const texture = new THREE.Texture(
				await decoded(mapFileUrl(base, info.light.atlas))
			);
			texture.needsUpdate = true;
			// glTF's v runs down the image, as the atlas is written.
			texture.flipY = false;
			texture.colorSpace = THREE.SRGBColorSpace;
			texture.channel = 1;
			// Blocks sit side by side: mipmaps would mix faces' light.
			texture.generateMipmaps = false;
			texture.minFilter = THREE.LinearFilter;
			texture.magFilter = THREE.LinearFilter;
			return texture;
		} catch {
			return null;
		}
	}

	async function loadProbes(info: MapInfo): Promise<MapProbes | null> {
		if (!info.light) {
			return null;
		}
		try {
			const answer = await fetch(mapFileUrl(base, info.light.probes));
			return answer.ok ? probesFromJson(await answer.json()) : null;
		} catch {
			return null;
		}
	}

	/** How much of the sun reaches a merc standing at `feet`, 0 to 1. */
	function sunReaches(map: Shown, feet: Three.Vector3, toSun: Three.Vector3) {
		const ray = new THREE.Raycaster();
		ray.far = SUN_REACH;
		let lit = 0;
		for (const height of SUN_CHECKS) {
			ray.set(feet.clone().setY(feet.y + height), toSun);
			lit += ray.intersectObject(map.group, true).length === 0 ? 1 : 0;
		}
		return lit / SUN_CHECKS.length;
	}

	/** Turns and moves the map so the spot is the origin, facing +z. */
	function stand(spot: { facing: number; position: [number, number, number] }) {
		if (!shown) {
			return;
		}
		yaw = -spot.facing;
		const at = new THREE.Vector3(...spot.position).applyAxisAngle(
			new THREE.Vector3(0, 1, 0),
			yaw
		);
		shown.group.rotation.set(0, yaw, 0);
		shown.group.position.copy(at.negate());
		shown.group.updateMatrixWorld(true);
		shown.lighting.follow();
		const bounds = new THREE.Box3().setFromObject(shown.group);
		const corners = [bounds.min, bounds.max];
		extent = Math.max(
			...corners.flatMap((corner) => [
				Math.abs(corner.x),
				Math.abs(corner.y),
				Math.abs(corner.z),
			])
		);
	}

	async function show(
		where: SceneMap | null,
		maps: readonly MapInfo[],
		onProgress?: (done: number) => void,
		options: { hidden?: boolean } = {}
	): Promise<string | null> {
		token += 1;
		const mine = token;
		if (!where) {
			free();
			return null;
		}
		const found = findSpot(maps, where);
		if (typeof found === "string") {
			free();
			return found;
		}
		if (shown?.id !== where.id) {
			free();
			try {
				const next = await loadMap(found.info, onProgress);
				if (mine !== token) {
					next.lighting.dispose();
					disposeTree(THREE, next.gltf.scene);
					next.sky?.dispose();
					return null;
				}
				shown = next;
				next.group.visible = options.hidden !== true;
				scene.add(next.group);
			} catch {
				return `The map ${found.info.name} did not load, so the scene plays on its background`;
			}
		}
		stand(found.spot);
		return null;
	}

	return {
		get active() {
			return shown !== null;
		},
		blocked(from, to) {
			if (!shown) {
				return null;
			}
			const start = new THREE.Vector3(...from);
			const way = new THREE.Vector3(...to).sub(start);
			const far = way.length();
			if (far <= 0) {
				return null;
			}
			const ray = new THREE.Raycaster(start, way.normalize(), 0, far);
			const [first] = ray.intersectObject(shown.group, true);
			return first ? first.distance : null;
		},
		dispose() {
			token += 1;
			free();
		},
		get extent() {
			return extent;
		},
		get group() {
			return shown?.group ?? null;
		},
		ground(ray) {
			if (!shown) {
				return null;
			}
			const up = new THREE.Vector3();
			for (const hit of ray.intersectObject(shown.group, true)) {
				if (!hit.face) {
					continue;
				}
				up.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
				if (up.y > WALKABLE) {
					return [hit.point.x, hit.point.y, hit.point.z];
				}
			}
			return null;
		},
		lightAt(feet, knownReach): MapLight | null {
			if (!shown) {
				return null;
			}
			const direction = new THREE.Vector3(
				...shown.info.sun.direction
			).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
			const light: MapLight = {
				ambient: shown.info.ambient,
				sun: {
					color: shown.info.sun.color,
					direction: [direction.x, direction.y, direction.z],
				},
			};
			if (!shown.probes) {
				return light;
			}
			const ground = new THREE.Vector3(...feet);
			const local = shown.gltf.scene.worldToLocal(
				ground.clone().setY(ground.y + 1)
			);
			const here = probeAt(shown.probes, [local.x, local.y, local.z]);
			if (!here) {
				return light;
			}
			const toSun = direction.clone().normalize().negate();
			return {
				...light,
				here: {
					sh: cubeToSh(here.cube, yaw, 1),
					sun: {
						intensity: shown.probes.sun.intensity,
						reaches: knownReach ?? sunReaches(shown, ground, toSun),
					},
				},
			};
		},
		show,
		get sky() {
			return shown?.sky ? { texture: shown.sky, yaw } : null;
		},
	};
}
