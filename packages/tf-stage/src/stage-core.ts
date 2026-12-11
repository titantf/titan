// What every stage on a canvas starts from: three.js loaded, a renderer, a
// scene lit by one of the light moods, a camera, and the class models loaded
// once each. The loadout's one-merc stage (merc-stage.ts) and the Easy SFM
// stage (sfm-stage.ts) both stand on it.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { assetBase, classModelUrl } from "./assets";
import { promiseCache } from "./cache";
import type { StageKit } from "./kit";
import { loadStageKit } from "./kit";
import type { LightId, Lighting } from "./lighting";
import { createLighting } from "./lighting";
import type { TeamSkins } from "./team-skins";
import { createTeamSkins } from "./team-skins";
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
	renderer: Three.WebGLRenderer;
	scene: Three.Scene;
	/** The team skins (BLU), their textures loaded once per stage. */
	skins: TeamSkins;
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

	const loader = new GLTFLoader();
	loader.setMeshoptDecoder(MeshoptDecoder);
	// Textures inside a GLB load as <img>, not through fetch: the site's
	// content policy lets images come from blob: but not connections.
	loader.register((parser) => {
		parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
		return { name: "TITAN_img_textures" };
	});
	const load = (url: string, onProgress?: (event: ProgressEvent) => void) =>
		loader.loadAsync(url, onProgress);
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
