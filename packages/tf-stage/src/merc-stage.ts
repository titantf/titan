// One merc on one canvas: a TF2 class model wearing real TF2 items, standing
// in TF2's stand pose for the weapon in its hands and breathing, seen from
// the three-quarter view of the game's loadout screen. Framework free: a page
// creates the stage on a canvas, hands it a merc, and disposes it.
//
//   const stage = await createMercStage(canvas);
//   await stage.setMerc({ cls: "soldier", items: ["player/items/soldier/soldier_hat"] });
//   stage.dispose();

import type { TfClass } from "@hype/tf-equipped";

import { CLASS_HEIGHTS, CLASS_YAW, STAGE_YAW } from "./classes";
import { createClipLibrary, holdsWeapon } from "./clips";
import type { StageItem } from "./dress";
import { cutHead, type HeadView, headFrame } from "./head-view";
import type { LightId } from "./lighting";
import { type BuiltMerc, buildMerc, type MercPose } from "./merc-build";
import { mercFrame } from "./merc-frame";
import { loadJump, type MercJump, startJump } from "./merc-jump";
import { mercFloor, SHADOW_DEEP } from "./room";
import {
	createStageCore,
	prefersReducedMotion,
	type StageCoreOptions,
} from "./stage-core";
import { fetchStances, type Stances } from "./stance";
import type { TeamId } from "./team";
import { createTurner } from "./turn";
import { type UnusualEffectId, unusualId } from "./unusual-ids";
import { type UnusualHalo, unusualHalo } from "./unusual-sprite";

export interface MercStageOptions extends StageCoreOptions {
	/** Stands him on the bottom edge of the canvas: a level camera puts the
	 * front of his soles on the edge, for every class, pose, weapon and
	 * canvas size, so a page can stand the canvas on something (a podium
	 * block) and draw his shadow there; the stage draws none. Off by
	 * default: the loadout's view, his feet some way above the bottom. */
	grounded?: boolean;
	/** Drag to turn, click to jump. On by default. */
	interactive?: boolean;
	/** Called as the stage loads a merc, shows it, or fails to (with why). */
	onState?: (state: "loading" | "ready" | "failed", error?: unknown) => void;
	/** Holds still: no breathing, no clip, no spin,
	 * no jump. Follows the user's
	 * prefers-reduced-motion setting by default. */
	reducedMotion?: boolean;
	/** Classes keep their size next to each other (a Scout is shorter than a
	 * Heavy) when the view frames every class alike. On by default. */
	relativeHeights?: boolean;
}

export interface MercSpec {
	/** One of TF2's animations by name ("kazotsky_kick"), in place of the
	 * pose: played, or held at a moment from 0 to 1 of its length. His hands
	 * are empty where TF2's are. A class without it stands in his pose. */
	act?: { clip: string; hold?: number };
	cls: TfClass;
	/** Items to put on, by TF2 model path or with paint and body groups. */
	items?: readonly (string | StageItem)[];
	/** The slot of the weapon in the merc's hands (primary, secondary,
	 * melee...), for its stand pose; or "idle" or "proud" to play the class
	 * model's own clip. "primary" by default. */
	pose?: MercPose;
	/** The team whose skin he and his items wear; RED by default. */
	team?: TeamId;
	/** An unusual effect over the head, by id or by TF2's particle id. */
	unusual?: UnusualEffectId | number;
	/** "head" shows the head alone, cut off below the jaw with what is worn
	 * on it, holding still (head-view.ts). The whole merc by default. */
	view?: "full" | "head";
	/** Radians about the upright; the loadout's three-quarter view by
	 * default. */
	yaw?: number;
}

export interface MercStage {
	dispose: () => void;
	/** Jumps on the spot and lands. The first jump loads the class's clips
	 * and spins him while they come in; a head, or a class without them,
	 * only spins. */
	jump: () => Promise<void>;
	/** Changes the light mood (Studio, 2Fort noon, Dusk, Spotlight). */
	setLight: (light: LightId) => void;
	/** Shows this merc once it is built; answers false if it could not be. */
	setMerc: (spec: MercSpec) => Promise<boolean>;
	/** Poses the merc on stage again, without rebuilding it. A head keeps
	 * its pose. */
	setPose: (pose: MercPose) => void;
	setYaw: (yaw: number) => void;
	/** Spins the merc once around. */
	spin: () => void;
}

/** The view frames the tallest class with a little room over his hat. */
const FRAME_HEIGHT = 1.1;
const FOV = 24;
/** How fast his shadow fades as he rises, over his height. */
const SHADE_LIFT = 2;

export async function createMercStage(
	canvas: HTMLCanvasElement,
	options: MercStageOptions = {}
): Promise<MercStage> {
	const core = await createStageCore(canvas, FOV, options);
	const { base, camera, kit, load, renderer, scene } = core;
	const { THREE } = kit;
	const reducedMotion = options.reducedMotion ?? prefersReducedMotion();
	const relative = options.relativeHeights ?? true;

	const turntable = new THREE.Group();
	scene.add(turntable);
	// Grounded, the bottom edge cuts through the floor at his toes, so a
	// shadow would end in a straight line: the page's own floor (a podium's
	// top face) draws it instead.
	const floor = options.grounded ? null : mercFloor(THREE, turntable);

	const turns = options.interactive ?? true;
	const turner = createTurner(canvas, STAGE_YAW, turns, reducedMotion, () => {
		jump();
	});
	const library = createClipLibrary(base, load, core.classModel);
	let disposed = false;
	let token = 0;
	/** The jump he is in, and how high the camera stands without it. */
	let jumping: MercJump | null = null;
	let eye = 0;
	let current: {
		built: BuiltMerc;
		cls: TfClass;
		halo: UnusualHalo | null;
		head: HeadView | null;
		/** His jump, loaded on the first one; null in it when he has none. */
		jumps: ReturnType<typeof loadJump> | null;
		pose: MercPose;
		unusual: UnusualEffectId | null;
	} | null = null;

	function place() {
		if (!current) {
			return;
		}
		const { built, cls, head } = current;
		const tall = relative ? CLASS_HEIGHTS[cls] : 1;
		const scale = built.height > 0 ? tall / built.height : 1;
		turntable.scale.setScalar(scale);
		if (head) {
			floor?.hide();
		} else {
			floor?.place(built);
		}
		// All below the cut of a head stays undrawn.
		renderer.clippingPlanes = head
			? [new THREE.Plane(new THREE.Vector3(0, 1, 0), -head.cut * scale)]
			: [];
		frame();
	}

	function frame() {
		const { clientWidth, clientHeight } = canvas;
		if (!(clientWidth && clientHeight)) {
			return;
		}
		renderer.setSize(clientWidth, clientHeight, false);
		camera.aspect = clientWidth / clientHeight;
		const scale = turntable.scale.x;
		if (current?.head) {
			const { distance, x, y } = headFrame(current.head, {
				aspect: camera.aspect,
				effect: current.unusual !== null,
				fov: FOV,
				scale,
				turns,
			});
			camera.position.set(x, y, distance);
			eye = y;
			camera.lookAt(x, y, 0);
			camera.updateProjectionMatrix();
			return;
		}
		// Grounded, the front of his soles touches the bottom edge (a model
		// without foot bones: half his footprint).
		const soles = current
			? (current.built.soles ?? (current.built.foot * SHADOW_DEEP) / 2)
			: 0;
		const reach = soles * scale;
		const { position, target } = mercFrame({
			aspect: camera.aspect,
			fov: FOV,
			ground: options.grounded ? { reach } : undefined,
			height: FRAME_HEIGHT,
			width: current ? current.built.width * scale : 0,
		});
		camera.position.set(...position);
		[, eye] = position;
		camera.lookAt(...target);
		camera.updateProjectionMatrix();
	}

	const resizeObserver = new ResizeObserver(frame);
	resizeObserver.observe(canvas);
	let visible = true;
	const intersection = new IntersectionObserver(([entry]) => {
		visible = Boolean(entry?.isIntersecting);
	});
	intersection.observe(canvas);

	/** Moves a jump on. The camera goes half of the way up with him, so a
	 * tall hat stays in view; grounded, his feet leave the edge he stands on
	 * and there is room over his head already. */
	function jumpOn(delta: number) {
		if (!(jumping && current)) {
			return;
		}
		const lift = jumping.step(delta);
		if (lift === null) {
			jumping = null;
		}
		const up = lift ?? 0;
		const rise = up * current.built.height * turntable.scale.x;
		camera.position.y = eye + (options.grounded ? 0 : rise / 2);
		floor?.shade(1 - up * SHADE_LIFT);
	}

	/** Ends a jump where he stands, before he changes. */
	function endJump() {
		jumping?.stop();
		jumping = null;
		camera.position.y = eye;
		floor?.shade(1);
	}

	async function jump(): Promise<void> {
		const entry = current;
		if (reducedMotion || jumping || !entry) {
			return;
		}
		if (entry.head) {
			turner.spin();
			return;
		}
		if (!entry.jumps) {
			// Something to see while the clips load.
			turner.spin();
			entry.jumps = loadJump(library, entry.cls, entry.pose).catch(() => null);
		}
		const clips = await entry.jumps;
		if (disposed || entry !== current || jumping) {
			return;
		}
		if (clips) {
			jumping = startJump(THREE, entry.built, clips);
		} else {
			turner.spin();
		}
	}

	const clock = new THREE.Clock();
	renderer.setAnimationLoop(() => {
		const delta = Math.min(clock.getDelta(), 0.1);
		if (!visible || document.hidden) {
			return;
		}
		turntable.rotation.y = turner.step(delta);
		if (current) {
			if (jumping) {
				jumpOn(delta);
			} else {
				current.built.animate(delta, clock.elapsedTime);
			}
			current.halo?.update(reducedMotion ? 0 : clock.elapsedTime, camera);
		}
		renderer.render(scene, camera);
	});

	function release(entry: NonNullable<typeof current>) {
		entry.halo?.dispose();
		entry.head?.release();
		entry.built.release();
	}

	/** Puts a built merc on the turntable in place of the one before. */
	function show(built: BuiltMerc, spec: MercSpec) {
		endJump();
		if (current) {
			release(current);
		}
		const yaw = spec.yaw ?? CLASS_YAW[spec.cls] ?? STAGE_YAW;
		const effect = unusualId(spec.unusual) ?? null;
		const head = spec.view === "head" ? cutHead(THREE, built, yaw) : null;
		turntable.add(built.root);
		current = {
			built,
			cls: spec.cls,
			halo: null,
			head,
			jumps: null,
			pose: spec.act ? "idle" : (spec.pose ?? "primary"),
			unusual: effect,
		};
		place();
		if (effect && built.head) {
			current.halo = unusualHalo(
				THREE,
				effect,
				built.head,
				relative ? CLASS_HEIGHTS[spec.cls] : 1,
				scene
			);
		}
		turner.setYaw(yaw);
	}

	async function setMerc(spec: MercSpec): Promise<boolean> {
		token += 1;
		const mine = token;
		const live = () => !disposed && mine === token;
		options.onState?.("loading");
		try {
			const [gltf, stances, skin, act] = await Promise.all([
				core.classModel(spec.cls),
				fetchStances(base, spec.cls).catch((): Stances | null => null),
				core.skins.skin(spec.team ?? "red"),
				spec.act ? library.clip(spec.cls, spec.act.clip) : null,
			]);
			if (!live()) {
				return false;
			}
			const items = (spec.items ?? []).map((item) =>
				typeof item === "string" ? { model: item } : item
			);
			const built = await buildMerc({
				act: act && {
					armed: holdsWeapon(spec.cls, act.info),
					clip: act.clip,
					hold: spec.act?.hold,
				},
				base,
				gltf,
				items,
				kit,
				load,
				pose: spec.pose ?? "primary",
				// A head moving on its cut neck would leave its own cut.
				reducedMotion: reducedMotion || spec.view === "head",
				skin,
				stances,
			});
			if (!live()) {
				built.release();
				return false;
			}
			show(built, spec);
			options.onState?.("ready");
			return true;
		} catch (error) {
			if (live()) {
				options.onState?.("failed", error);
			}
			return false;
		}
	}

	return {
		dispose() {
			disposed = true;
			token += 1;
			resizeObserver.disconnect();
			intersection.disconnect();
			turner.dispose();
			if (current) {
				release(current);
				current = null;
			}
			floor?.dispose();
			core.dispose();
		},
		jump,
		setLight: core.lighting.set,
		setMerc,
		setPose(pose) {
			if (current && !current.head) {
				endJump();
				current.pose = pose;
				current.jumps = null;
				current.built.pose(pose);
				place();
			}
		},
		setYaw: turner.setYaw,
		spin: turner.spin,
	};
}
