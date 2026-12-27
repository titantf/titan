// The three.js side of the worn look viewer. Only ever loaded through a
// dynamic import (worn-look-3d.tsx), so three stays out of every page's first
// load. A port of Engineering's test viewer (hype-avatar spike, viewer.html):
// team skins, bodygroups, cosmetics bound to the player's bones, paint, the
// game's own character shading and the standing animation.

import { createPace, dropFlyaways } from "@hype/tf-stage";
import {
	AnimationMixer,
	Group,
	type Material,
	Mesh,
	type MeshStandardMaterial,
	NoBlending,
	type Object3D,
	OrthographicCamera,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	SRGBColorSpace,
	Vector2,
	Vector3,
	type WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { Effect } from "@/components/worn-look/fx-player";
import { effectRoom } from "./effect-room";
import { borrowClips } from "./engine-clip";
import { createFigureEffects } from "./engine-effects";
import { aimSweep, measureSweep, type Sweep, withEffects } from "./engine-fit";
import { aimHead, VIEW_FOV } from "./engine-head";
import { figureLoader } from "./engine-loader";
import { isMesh, type Owned, prepare } from "./engine-materials";
import { bestStillTime, bonemerge, findBone } from "./engine-rig";
import { openSurface } from "./engine-shared";
import { createTurn } from "./engine-turn";
import { createFigureView, type FigureView } from "./engine-view";
import type { AttachedEffect, WornModels } from "./look";

export interface ViewerOptions {
	/** Plays the standing loop and the idle turn. Off: one still moment. */
	animate: boolean;
	bodygroups?: Record<string, number>;
	canvas: HTMLCanvasElement;
	/** Animation baked into the class model; the standing loop by default. */
	clip?: string;
	/** Unusual effect played on the head. `base` ends with a slash. */
	effect?: { base: string; id: number };
	/**
	 * Effects on the class model's attachments (engine-effects.ts). Given,
	 * even empty, the figure can take effects later (Viewer.setEffects).
	 */
	effects?: AttachedEffect[];
	/** A mini hat, on `player` (look.ts). */
	hat?: WornModels["hat"];
	/** Holds the clip at this share of its length (0 to 1): a stance. */
	hold?: number;
	/** Cosmetics worn on it. `paint` is "rrggbb". */
	items: { url: string; paint?: string }[];
	/**
	 * URL of a class model whose animations this figure plays, matched by
	 * bone name: a `!skins` model on that class (engine-clip.ts).
	 */
	motion?: string;
	/** Called once the first frames are on screen. */
	onReady?: () => void;
	/** A pet: `player` is its model (look.ts). */
	pet?: WornModels["pet"];
	/** URL of the class model. */
	player: string;
	/** Turn of a model that does not stand by itself: x, y, z in radians. */
	pose?: readonly [number, number, number];
	/**
	 * Draw through the page's one shared WebGL context (engine-shared.ts)
	 * onto `canvas` as a plain 2D canvas, so one page can show a whole squad.
	 * A figure with effects keeps a context of its own.
	 */
	shared?: boolean;
	team: "red" | "blu";
	/** What the figure does when nobody drags it. */
	turn: "sway" | "spin" | "none";
	/**
	 * Whole figure, head and shoulders, or the head alone: cut off below the
	 * jaw with everything worn on it (the bounty trophy).
	 */
	view: WornView;
	/** Under 1 steps back from the view, so a tall effect fits (default 1). */
	zoom?: number;
}

export type WornView = "full" | "bust" | "head";

export interface Viewer extends FigureView {
	dispose: () => void;
	/** Swaps the effects on the attachments (a viewer made with `effects`). */
	setEffects: (effects: readonly AttachedEffect[]) => void;
	/** Stops drawing while off screen or in a hidden tab. */
	setRunning: (on: boolean) => void;
}

/** Loads the class model, dressed. The worn effect plays at `anchor`. */
async function loadFigure(
	options: ViewerOptions,
	owned: Owned
): Promise<{ anchor: Object3D; group: Group; player: GLTF }> {
	if (options.hat) {
		const { loadHatFigure } = await import("./engine-hat");
		return loadHatFigure(options.hat, options.player, owned);
	}
	if (options.pet) {
		const { loadPetFigure } = await import("./engine-hat");
		return loadPetFigure(options.pet, options.player, owned);
	}
	const loader = figureLoader();
	const team = options.team === "blu" ? 1 : 0;
	const [player, motion, ...items] = await Promise.all([
		loader.loadAsync(options.player),
		// Without its class's animations the figure stands in its rest pose.
		options.motion ? loader.loadAsync(options.motion).catch(() => null) : null,
		// A cosmetic that fails to load is left off; the player still shows.
		...options.items.map((item) =>
			loader.loadAsync(item.url).catch(() => null)
		),
	]);
	if (motion) {
		player.animations = borrowClips(
			motion.animations,
			motion.scene,
			player.scene
		);
		disposeScene(motion.scene);
	}
	await Promise.all([
		prepare(player, team, options.bodygroups ?? {}, undefined, owned),
		...items.map((item, i) =>
			item ? prepare(item, team, {}, options.items[i]?.paint, owned) : null
		),
	]);
	if (options.pose) {
		player.scene.rotation.set(...options.pose);
	}
	const group = new Group();
	group.add(player.scene);
	for (const item of items) {
		if (item) {
			group.add(item.scene);
			bonemerge(player.scene, item.scene);
		}
	}
	const anchor = findBone(player.scene, "bip_head") ?? group;
	return { anchor, group, player };
}

/** Gives back the GPU side of a model loaded only for its animations. */
function disposeScene(root: Object3D): void {
	root.traverse((o) => {
		if (isMesh(o)) {
			o.geometry.dispose();
			const material = o.material as MeshStandardMaterial;
			material.map?.dispose();
			material.dispose();
		}
	});
}

/**
 * Points the camera at head and shoulders (or, when the figure could not be
 * measured, at the whole figure). An unusual effect needs room above the
 * head, so the camera steps back. engine-fit.ts frames the whole figure.
 */
function aimCamera(
	camera: PerspectiveCamera,
	player: GLTF,
	bust: boolean,
	headroom: boolean
): void {
	const target = new Vector3();
	const anchor = findBone(player.scene, bust ? "bip_head" : "bip_pelvis");
	if (anchor) {
		anchor.getWorldPosition(target);
		target.y += bust ? 0.05 : -0.02;
	}
	const back = headroom ? 1.22 : 1;
	if (headroom) {
		target.y += bust ? 0.09 : 0.17;
	}
	camera.position.set(
		target.x,
		target.y + (bust ? 0.08 : 0.2),
		target.z + (bust ? 2.15 : 4.2) * back
	);
	camera.lookAt(target);
}

/** How long an effect has already been playing when it first shows. */
const EFFECT_WARM = 4;

/**
 * The worn unusual effect on the head bone, or on the mini hat. The player is a chunk of its
 * own, loaded only here. An effect that fails to load is left off.
 */
async function loadWornEffect(
	wanted: NonNullable<ViewerOptions["effect"]>,
	scene: Scene,
	anchor: Object3D,
	owned: Owned
): Promise<Effect | null> {
	try {
		const { loadEffect } = await import("@/components/worn-look/fx-player");
		const effect = await loadEffect(wanted.base, wanted.id, scene, anchor);
		for (const texture of Object.values(effect.textures)) {
			owned.textures.add(texture);
		}
		effect.group.traverse((o) => {
			if (isMesh(o)) {
				owned.materials.add(o.material as Material);
			}
		});
		return effect;
	} catch {
		return null;
	}
}

/**
 * The game adds glowing particles up in linear light. A plain canvas adds
 * them up in sRGB, which turns dense effects white. So with an effect the
 * scene is drawn into an sRGB target (the GPU then blends in linear light)
 * and copied to the canvas. Glow is light with no opacity, and a browser may
 * leave out a fully transparent pixel: it gets the smallest opacity there is.
 */
function linearDraw(
	renderer: WebGLRenderer,
	scene: Scene,
	camera: PerspectiveCamera,
	owned: Owned
): () => void {
	const size = renderer.getDrawingBufferSize(new Vector2());
	const target = new WebGLRenderTarget(size.x, size.y, {
		colorSpace: SRGBColorSpace,
		samples: 4,
	});
	const material = new ShaderMaterial({
		blending: NoBlending,
		depthTest: false,
		depthWrite: false,
		fragmentShader:
			"uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = texture2D(t, vUv);\n#include <colorspace_fragment>\nvec3 c = gl_FragColor.rgb; gl_FragColor.a = max(gl_FragColor.a, step(0.002, max(c.r, max(c.g, c.b))) / 255.0);\n}",
		uniforms: { t: { value: target.texture } },
		vertexShader:
			"varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
	});
	const copy = new Mesh(new PlaneGeometry(2, 2), material);
	copy.frustumCulled = false;
	const copyScene = new Scene().add(copy);
	const copyCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	owned.targets.add(target);
	owned.materials.add(material);
	return () => {
		renderer.getDrawingBufferSize(size);
		if (target.width !== size.x || target.height !== size.y) {
			target.setSize(size.x, size.y);
		}
		renderer.setRenderTarget(target);
		renderer.setClearColor(0x00_00_00, 0);
		renderer.clear();
		renderer.render(scene, camera);
		renderer.setRenderTarget(null);
		renderer.render(copyScene, copyCamera);
	};
}

/**
 * Starts the figure's animation and gives a function that moves it to a
 * time, with how long the moving clip is (0 when it holds still). A stance
 * (`hold`) and a still figure do not move: the clip stays at one moment.
 */
function startClip(
	options: ViewerOptions,
	player: GLTF
): { duration: number; moveTo: (time: number) => void } {
	const still = { duration: 0, moveTo: () => undefined };
	const wanted = options.clip ?? "idle";
	const clip =
		player.animations.find((c) => c.name === wanted) ??
		player.animations.find((c) => c.name === "idle");
	if (!clip) {
		return still;
	}
	// Before the mixer binds it: a bone thrown far away shrinks the figure.
	dropFlyaways(clip, player.scene);
	const mixer = new AnimationMixer(player.scene);
	mixer.clipAction(clip).play();
	if (options.hold !== undefined) {
		mixer.setTime(Math.min(Math.max(options.hold, 0), 0.999) * clip.duration);
		return still;
	}
	// A cut-off head holds still (it can still turn and play its effect):
	// a breathing loop would move the chin through the cut.
	if (!options.animate || options.view === "head") {
		mixer.setTime(
			clip.name === "idle"
				? bestStillTime(player, mixer, clip.duration)
				: clip.duration * 0.35
		);
		return still;
	}
	mixer.setTime(0);
	return {
		duration: clip.duration,
		moveTo: (time) => mixer.setTime(time),
	};
}

/**
 * The room of a figure that turns on screen; null for any other view. A still
 * render (turn "none", the render route's pictures) keeps its portrait framing.
 * One of no class's size (`!skins`, a pet, a lone robot head without a pelvis)
 * is always measured, and so is one that can take effects, which need room
 * also where it stands still (low performance mode, reduced motion).
 */
function sweepFor(
	options: ViewerOptions,
	group: Group,
	moveTo: (time: number) => void,
	duration: number
): Sweep | null {
	const classSized =
		!(options.motion || options.pet) && findBone(group, "bip_pelvis") !== null;
	const roomy = options.turn !== "none" || Boolean(options.effects);
	if (options.view !== "full" || (classSized && !roomy)) {
		return null;
	}
	const room = effectRoom(options.effect?.id, classSized);
	return measureSweep(group, moveTo, duration, room);
}

export async function createViewer(options: ViewerOptions): Promise<Viewer> {
	const { canvas } = options;
	const bust = options.view === "bust";
	// Throws when WebGL is missing; the component then shows its fallback.
	const shared =
		options.shared === true && !(options.effect || options.effects);
	const surface = openSurface(canvas, shared);
	const { renderer } = surface;

	const owned: Owned = {
		materials: new Set(),
		targets: new Set(),
		textures: new Set(),
	};
	const scene = new Scene();
	const headOnly = options.view === "head";
	const camera = new PerspectiveCamera(VIEW_FOV[options.view], 1, 0.05, 50);
	camera.zoom = options.zoom ?? 1;
	const turn = createTurn(canvas, options);
	// The whole figure's turning reach, measured once per loaded model; the
	// camera distance follows the canvas shape on every resize.
	let sweep: Sweep | null = null;
	let framed: Group | null = null;
	let { effects } = options;
	const aim = () => {
		if (sweep && framed) {
			aimSweep(camera, framed, withEffects(sweep, effects));
		}
		turn.redraw();
	};
	const fit = () => {
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		if (width === 0 || height === 0) {
			return;
		}
		surface.setSize(width, height);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		aim();
	};
	const observer = new ResizeObserver(fit);
	observer.observe(canvas);

	let disposed = false;
	const dispose = () => {
		if (disposed) {
			return;
		}
		disposed = true;
		surface.setLoop(null);
		observer.disconnect();
		turn.detach();
		scene.traverse((o) => {
			if (isMesh(o)) {
				o.geometry.dispose();
			}
		});
		for (const kind of [owned.materials, owned.textures, owned.targets]) {
			for (const item of kind) {
				item.dispose();
			}
		}
		surface.dispose();
	};

	try {
		const { anchor, group, player } = await loadFigure(options, owned);
		framed = group;
		scene.add(group);
		const { duration, moveTo } = startClip(options, player);
		scene.updateMatrixWorld(true);
		const cut = headOnly
			? aimHead(camera, group, player, Boolean(options.effect))
			: null;
		if (cut) {
			surface.setCut(cut);
		} else {
			sweep = sweepFor(options, group, moveTo, duration);
		}
		if (!(cut || sweep)) {
			aimCamera(camera, player, bust || headOnly, Boolean(options.effect));
		}
		fit();
		const effect = options.effect
			? await loadWornEffect(options.effect, scene, anchor, owned)
			: null;
		const attached = options.effects
			? createFigureEffects(scene, player, options.animate, () => turn.redraw())
			: null;
		attached?.set(options.effects ?? []);
		const draw =
			effect || attached
				? linearDraw(renderer, scene, camera, owned)
				: () => surface.draw(scene, camera);

		// On a slow device the figure moves less often, or holds still until it
		// is turned (tf-stage pace.ts).
		const pace = options.animate
			? createPace((most) => {
					surface.setSharpness(most);
					fit();
				})
			: null;
		let last = 0;
		let time = 0;
		let frames = 0;
		const frame = (ms: number) => {
			const gap = last === 0 ? 0 : (ms - last) / 1000;
			last = ms;
			const dt = pace ? pace.step(gap, turn.busy()) : Math.min(0.05, gap);
			if (dt === null) {
				return;
			}
			if (options.animate) {
				time += dt;
				moveTo(time);
			}
			const yaw = turn.step(dt, time);
			if (yaw === null) {
				return;
			}
			group.rotation.y = yaw;
			effect?.update(EFFECT_WARM + time);
			attached?.update(time);
			draw();
			frames += 1;
			if (frames === 2) {
				options.onReady?.();
			}
		};
		surface.setLoop(frame);

		return {
			...createFigureView(camera, turn),
			dispose: () => {
				attached?.dispose();
				dispose();
			},
			setEffects: (wanted) => {
				if (!disposed) {
					effects = [...wanted];
					aim();
					attached?.set(wanted);
				}
			},
			setRunning: (on) => {
				if (disposed) {
					return;
				}
				last = 0;
				turn.redraw();
				surface.setLoop(on ? frame : null);
			},
		};
	} catch (error) {
		dispose();
		throw error;
	}
}
