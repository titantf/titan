// What every stage on a canvas starts from: three.js loaded, a renderer, a
// scene lit by one of the light moods, a camera, and the class models loaded
// once each. The loadout's one-merc stage (merc-stage.ts) and the Easy SFM
// stage (sfm-stage.ts) both stand on it.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { assetBase, classModelUrl } from "./assets";
import { promiseCache } from "./cache";
import { loadStageKit, type StageKit } from "./kit";
import { createLighting, type LightId, type Lighting } from "./lighting";
import { createTeamSkins, type TeamSkins } from "./team-skins";
import { disposeTree } from "./tree";

export interface StageCoreOptions {
	/** Base URL of the assets; "/assets/tf" by default. */
	assetBase?: string;
	/** The light mood; "studio" (TF2's loadout light) by default. */
	light?: LightId;
	/** Keeps the drawing buffer after each frame, for a page that reads the
	 * canvas back (a still, a video). Off by default. */
	preserveDrawingBuffer?: boolean;
}

export interface StageCore {
	base: string;
	camera: Three.PerspectiveCamera;
	/** A class model, loaded once per stage; clones share its geometry. */
	classModel: (cls: string) => Promise<GLTF>;
	/** Frees the renderer, the light and every loaded class model. */
	dispose: () => void;
	kit: StageKit;
	lighting: Lighting;
	/** Loads a GLB (meshopt compressed or not), telling `onProgress` how
	 * many bytes are in. */
	load: (
		url: string,
		onProgress?: (event: ProgressEvent) => void
	) => Promise<GLTF>;
	/** `load` for a map: its textures come back decoded, the decoding done
	 * off the main thread, so a map's hundred-odd textures never decode in
	 * a frame. */
	loadMap: (
		url: string,
		onProgress?: (event: ProgressEvent) => void
	) => Promise<GLTF>;
	renderer: Three.WebGLRenderer;
	scene: Three.Scene;
	/** The team skins (BLU), their textures loaded once per stage. */
	skins: TeamSkins;
}

/** Resolves in a task of its own, after the work already queued. */
function nextTask(): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
}

export async function createStageCore(
	canvas: HTMLCanvasElement,
	fov: number,
	options: StageCoreOptions = {}
): Promise<StageCore> {
	const kit = await loadStageKit();
	const { GLTFLoader, MeshoptDecoder, THREE } = kit;
	const base = assetBase(options.assetBase);
	const renderer = new THREE.WebGLRenderer({
		alpha: true,
		antialias: true,
		canvas,
		powerPreference: "low-power",
		preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 100);
	const lighting = createLighting(kit, renderer, scene, options.light);

	/** A texture inside a GLB decoded to a bitmap off the main thread (three
	 * fetches its blob: URL, which the site's content policy lets through),
	 * or as an <img> when that fails. */
	class BitmapOrImageLoader extends THREE.ImageBitmapLoader {
		override load(
			url: string,
			onLoad?: (image: ImageBitmap) => void,
			onProgress?: (event: ProgressEvent) => void,
			onError?: (error: unknown) => void
		) {
			super.load(url, onLoad, onProgress, () => {
				new THREE.ImageLoader(this.manager).load(
					url,
					// The parser makes a texture of whichever it gets.
					onLoad as unknown as (image: HTMLImageElement) => void,
					onProgress,
					onError
				);
			});
		}
	}
	/** A GLB loader. Its textures are <img>, decoded when first drawn, or
	 * for a map bitmaps decoded off the main thread as they load, wherever
	 * three's own parser would use them (not older Safari and Firefox): a
	 * map has a hundred-odd textures to decode, a merc a few. A map's
	 * images also start a task apart: the parser makes a blob of each, and
	 * a hundred-odd blobs in one task held a frame up for 80 ms and more. */
	const gltfLoader = (bitmaps: boolean) => {
		const loader = new GLTFLoader();
		loader.setMeshoptDecoder(MeshoptDecoder);
		loader.register((parser) => {
			const { manager } = parser.options;
			parser.textureLoader =
				bitmaps && parser.textureLoader instanceof THREE.ImageBitmapLoader
					? new BitmapOrImageLoader(manager)
					: new THREE.TextureLoader(manager);
			if (bitmaps) {
				const loadSource = parser.loadImageSource.bind(parser);
				let queue = Promise.resolve();
				parser.loadImageSource = (index, imageLoader) => {
					const turn = queue.then(nextTask);
					queue = turn;
					return turn.then(() => loadSource(index, imageLoader));
				};
			}
			return { name: "TITAN_textures" };
		});
		return (url: string, onProgress?: (event: ProgressEvent) => void) =>
			loader.loadAsync(url, onProgress);
	};
	const load = gltfLoader(false);
	const loadMap = gltfLoader(true);
	const classModels = promiseCache(
		(cls): Promise<GLTF> => load(classModelUrl(base, cls))
	);
	const skins = createTeamSkins(kit, base);

	return {
		base,
		camera,
		classModel: classModels.get,
		dispose() {
			renderer.setAnimationLoop(null);
			lighting.dispose();
			skins.dispose();
			// The clones share these, so one pass over each loaded model frees
			// all of them, also a model that lands after the dispose.
			for (const pending of classModels.pending()) {
				pending
					.then((gltf) => disposeTree(THREE, gltf.scene))
					.catch(() => undefined);
			}
			renderer.dispose();
			// Give the context back now, but only once the canvas is gone: a
			// remount (React's strict mode) may already draw on it.
			if (!canvas.isConnected) {
				renderer.forceContextLoss();
			}
		},
		kit,
		lighting,
		load,
		loadMap,
		renderer,
		scene,
		skins,
	};
}

export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}
