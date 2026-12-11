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
import type { StageItem } from "./dress";
import type { LightId } from "./lighting";
import type { BuiltMerc, MercPose } from "./merc-build";
import { buildMerc } from "./merc-build";
import { blobShadow, shadowTexture } from "./room";
import type { StageCoreOptions } from "./stage-core";
import { createStageCore, prefersReducedMotion } from "./stage-core";
import type { Stances } from "./stance";
import { fetchStances } from "./stance";
import type { TeamId } from "./team";
import { createTurner } from "./turn";
import type { UnusualEffectId } from "./unusual-ids";
import { unusualId } from "./unusual-ids";
import type { UnusualHalo } from "./unusual-sprite";
import { unusualHalo } from "./unusual-sprite";

export interface MercStageOptions extends StageCoreOptions {
	/** Drag to turn, click to spin. On by default. */
	interactive?: boolean;
	/** Called as the stage loads a merc, shows it, or fails to. */
	onState?: (state: "loading" | "ready" | "failed") => void;
	/** Holds still: no breathing, no clip, no spin. Follows the user's
	 * prefers-reduced-motion setting by default. */
	reducedMotion?: boolean;
	/** Classes keep their size next to each other (a Scout is shorter than a
	 * Heavy) when the view frames every class alike. On by default. */
	relativeHeights?: boolean;
}

export interface MercSpec {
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
	/** Radians about the upright; the loadout's three-quarter view by
	 * default. */
	yaw?: number;
}

export interface MercStage {
	dispose: () => void;
	/** Changes the light mood (Studio, 2Fort noon, Dusk, Spotlight). */
	setLight: (light: LightId) => void;
	/** Shows this merc once it is built; answers false if it could not be. */
	setMerc: (spec: MercSpec) => Promise<boolean>;
	/** Poses the merc on stage again, without rebuilding it. */
	setPose: (pose: MercPose) => void;
	setYaw: (yaw: number) => void;
	/** Spins the merc once around. */
	spin: () => void;
}

/** The view frames the tallest class with a little room over his hat. */
const FRAME_HEIGHT = 1.1;
const FOV = 24;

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
	const shadow = blobShadow(THREE, shadowTexture(THREE));
	shadow.mesh.visible = false;
	scene.add(shadow.mesh);

	const turner = createTurner(
		canvas,
		STAGE_YAW,
		options.interactive ?? true,
		reducedMotion
	);
	let disposed = false;
	let token = 0;
	let current: {
		built: BuiltMerc;
		cls: TfClass;
		halo: UnusualHalo | null;
	} | null = null;

	function place() {
		if (!current) {
			return;
		}
		const { built, cls } = current;
		const tall = relative ? CLASS_HEIGHTS[cls] : 1;
		const scale = built.height > 0 ? tall / built.height : 1;
		turntable.scale.setScalar(scale);
		shadow.mesh.scale.set(
			built.foot * scale * 1.1,
			built.foot * scale * 0.7,
			1
		);
		shadow.mesh.position.y = 0.002;
		shadow.mesh.visible = true;
		frame();
	}

	function frame() {
		const { clientWidth, clientHeight } = canvas;
		if (!(clientWidth && clientHeight)) {
			return;
		}
		renderer.setSize(clientWidth, clientHeight, false);
		camera.aspect = clientWidth / clientHeight;
		const half = (FOV * Math.PI) / 360;
		const height = FRAME_HEIGHT;
		let distance = (height * 0.62) / Math.tan(half);
		if (current) {
			// A Heavy's minigun or a Sniper's rifle stays inside a narrow stage.
			const width = current.built.width * turntable.scale.x;
			const halfWide = Math.atan(Math.tan(half) * camera.aspect);
			distance = Math.max(
				distance,
				(width * 0.5) / Math.tan(halfWide) + width * 0.3
			);
		}
		camera.position.set(0, height * 0.55, distance);
		camera.lookAt(0, height * 0.5, 0);
		camera.updateProjectionMatrix();
	}

	const resizeObserver = new ResizeObserver(frame);
	resizeObserver.observe(canvas);
	let visible = true;
	const intersection = new IntersectionObserver(([entry]) => {
		visible = Boolean(entry?.isIntersecting);
	});
	intersection.observe(canvas);

	const clock = new THREE.Clock();
	renderer.setAnimationLoop(() => {
		const delta = Math.min(clock.getDelta(), 0.1);
		if (!visible || document.hidden) {
			return;
		}
		turntable.rotation.y = turner.step(delta);
		if (current) {
			current.built.animate(delta, clock.elapsedTime);
			current.halo?.update(reducedMotion ? 0 : clock.elapsedTime, camera);
		}
		renderer.render(scene, camera);
	});

	function release(entry: NonNullable<typeof current>) {
		entry.halo?.dispose();
		entry.built.release();
	}

	/** Puts a built merc on the turntable in place of the one before. */
	function show(built: BuiltMerc, spec: MercSpec) {
		if (current) {
			release(current);
		}
		turntable.add(built.root);
		current = { built, cls: spec.cls, halo: null };
		place();
		const effect = unusualId(spec.unusual);
		if (effect && built.head) {
			current.halo = unusualHalo(
				THREE,
				effect,
				built.head,
				relative ? CLASS_HEIGHTS[spec.cls] : 1,
				scene
			);
		}
		turner.setYaw(spec.yaw ?? CLASS_YAW[spec.cls] ?? STAGE_YAW);
	}

	async function setMerc(spec: MercSpec): Promise<boolean> {
		token += 1;
		const mine = token;
		const live = () => !disposed && mine === token;
		options.onState?.("loading");
		try {
			const [gltf, stances, skin] = await Promise.all([
				core.classModel(spec.cls),
				fetchStances(base, spec.cls).catch((): Stances | null => null),
				core.skins.skin(spec.team ?? "red"),
			]);
			if (!live()) {
				return false;
			}
			const items = (spec.items ?? []).map((item) =>
				typeof item === "string" ? { model: item } : item
			);
			const built = await buildMerc({
				base,
				gltf,
				items,
				kit,
				load,
				pose: spec.pose ?? "primary",
				reducedMotion,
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
		} catch {
			if (live()) {
				options.onState?.("failed");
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
			shadow.dispose();
			core.dispose();
		},
		setLight: core.lighting.set,
		setMerc,
		setPose(pose) {
			if (current) {
				current.built.pose(pose);
				place();
			}
		},
		setYaw: turner.setYaw,
		spin: turner.spin,
	};
}
