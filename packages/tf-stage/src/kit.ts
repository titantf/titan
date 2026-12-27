// three.js and its helpers, imported on demand and once per page, so the
// renderer stays out of the main bundle until a stage is on screen. Nothing
// here is on the GPU, so every stage on a page shares it.

import type * as Three from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
import type { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface StageKit {
	/** SkeletonUtils.clone: a copy of a skinned model with its own bones. */
	cloneSkinned: typeof clone;
	GLTFLoader: typeof GLTFLoader;
	MeshoptDecoder: typeof MeshoptDecoder;
	/** Orbit, pan and zoom with the pointer: the editor's free camera. */
	OrbitControls: typeof OrbitControls;
	/** Ink outlines round every mesh, for the cel look. */
	OutlineEffect: typeof OutlineEffect;
	RoomEnvironment: typeof RoomEnvironment;
	THREE: typeof Three;
}

let kit: Promise<StageKit> | null = null;

export function loadStageKit(): Promise<StageKit> {
	kit ??= Promise.all([
		import("three"),
		import("three/examples/jsm/loaders/GLTFLoader.js"),
		import("three/examples/jsm/libs/meshopt_decoder.module.js"),
		import("three/examples/jsm/utils/SkeletonUtils.js"),
		import("three/examples/jsm/environments/RoomEnvironment.js"),
		import("three/examples/jsm/effects/OutlineEffect.js"),
		import("three/examples/jsm/controls/OrbitControls.js"),
	]).then(([THREE, loader, meshopt, skeleton, room, outline, orbit]) => ({
		cloneSkinned: skeleton.clone,
		GLTFLoader: loader.GLTFLoader,
		MeshoptDecoder: meshopt.MeshoptDecoder,
		OrbitControls: orbit.OrbitControls,
		OutlineEffect: outline.OutlineEffect,
		RoomEnvironment: room.RoomEnvironment,
		THREE,
	}));
	kit.catch(() => {
		kit = null;
	});
	return kit;
}

/** True when the device can draw WebGL at all. */
export function hasWebGL(): boolean {
	try {
		const probe = document.createElement("canvas");
		const context = probe.getContext("webgl2") ?? probe.getContext("webgl");
		// Hand the probe's context straight back: browsers cap live contexts.
		context?.getExtension("WEBGL_lose_context")?.loseContext();
		return Boolean(context);
	} catch {
		return false;
	}
}
