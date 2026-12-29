// One merc on one canvas: a TF2 class model wearing real TF2 items, standing
// in TF2's stand pose for the weapon in its hands and breathing, seen from
// the three-quarter view of the game's loadout screen. Framework free: a page
// creates the stage on a canvas, hands it a merc, and disposes it.
//
//   const stage = await createMercStage(canvas);
//   await stage.setMerc({ cls: "soldier", items: ["player/items/soldier/soldier_hat"] });
//   stage.dispose();

import type { TfClass } from "@hype/tf-equipped";

import type { Vec3 } from "./camera";
import { CLASS_HEIGHTS, CLASS_YAW, ROBOT_HEIGHTS, STAGE_YAW } from "./classes";
import { cutHead, type HeadView } from "./head-view";
import { eyesOf } from "./killstreaks";
import { isLeaving, untilStaying } from "./leaving";
import { actOf } from "./merc-act";
import { type BuiltMerc, buildMerc, type MercPose } from "./merc-build";
import { createMercCamera, FOV, FRAME_HEIGHT, roomOf } from "./merc-camera";
import { loadJump, type MercJump, startJump } from "./merc-jump";
import { createMercParts } from "./merc-parts";
import type { MercRobot, MercSpec } from "./merc-spec";
import type { MercStage, MercStageOptions } from "./merc-stage-types";
import { createPace } from "./pace";
import { mercFloor } from "./room";
import { createStageCore, prefersReducedMotion } from "./stage-core";
import { createStageEffect } from "./stage-effect";
import { createTurner } from "./turn";

/** How fast his shadow fades as he rises, over his height. */
const SHADE_LIFT = 2;

export async function createMercStage(
	canvas: HTMLCanvasElement,
	options: MercStageOptions = {}
): Promise<MercStage> {
	const core = await createStageCore(canvas, FOV, options);
	const { base, camera, kit, load, renderer } = core;
	const { THREE } = kit;
	const reducedMotion = options.reducedMotion ?? prefersReducedMotion();
	const relative = options.relativeHeights ?? true;

	const turntable = new THREE.Group();
	core.scene.add(turntable);
	// Grounded, the bottom edge cuts through the floor at his toes, so a
	// shadow would end in a straight line: the page's own floor (a podium's
	// top face) draws it instead.
	const floor =
		options.grounded || options.cutout ? null : mercFloor(THREE, turntable);

	const turns = options.interactive ?? true;
	const turner = createTurner(canvas, STAGE_YAW, turns, reducedMotion, () => {
		jump();
	});
	const parts = createMercParts(core);
	const view = createMercCamera(camera, {
		cutout: options.cutout ?? false,
		grounded: options.grounded ?? false,
		still: reducedMotion,
		turns,
	});
	let disposed = false;
	let token = 0;
	/** How he first stands: where a reset turns him back to. */
	let rest = STAGE_YAW;
	/** The jump he is in. */
	let jumping: MercJump | null = null;
	/** The canvas shows an older picture than the scene. */
	let dirty = true;
	const effects = createStageEffect(core, {
		changed: () => {
			dirty = true;
		},
		playEffect: options.playEffect,
		still: reducedMotion,
	});
	let current: {
		built: BuiltMerc;
		cls: TfClass;
		head: HeadView | null;
		/** His jump, loaded on the first one; null in it when he has none. */
		jumps: ReturnType<typeof loadJump> | null;
		pose: MercPose;
		/** How far out his taunt gets (createMercCamera's reachOf). */
		reach: readonly Vec3[] | null;
		robot: MercRobot | null;
		/** The height his view holds, for one of normal size. */
		room: number;
		/** An effect plays on him. */
		unusual: boolean;
	} | null = null;

	/** How tall he stands in the scene. */
	function tallOf({
		cls,
		robot,
	}: {
		cls: TfClass;
		robot?: MercRobot | null;
	}): number {
		const heights = robot ? ROBOT_HEIGHTS : CLASS_HEIGHTS;
		return (relative ? heights[cls] : 1) * (robot?.scale ?? 1);
	}

	/** Tells the page who stands there, as the camera sees him now. */
	function tellFigure() {
		if (!(current && options.onFigure)) {
			return;
		}
		const { built, robot } = current;
		let normalTop: number | null = null;
		if (robot && robot.scale !== 1) {
			camera.updateMatrixWorld();
			const top = new THREE.Vector3(0, tallOf(current) / robot.scale, 0);
			normalTop = (1 - top.project(camera).y) / 2;
		}
		options.onFigure({ complete: built.complete, normalTop, robot });
	}

	function place() {
		if (!current) {
			return;
		}
		const { built, head } = current;
		const scale = built.height > 0 ? tallOf(current) / built.height : 1;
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
		aim();
	}

	/** Stands the camera where it sees him. */
	function aim() {
		dirty = true;
		const { rotation, scale } = turntable;
		const who = current && { ...current, tall: tallOf(current) };
		view.aim(who, { scale: scale.x, yaw: rotation.y });
	}

	// A new size empties the canvas after the frame's own draw, so he is drawn
	// again at once, or he would blink.
	const resizeObserver = new ResizeObserver(() => {
		frame();
		tellFigure();
		effects.draw();
	});
	resizeObserver.observe(canvas);
	let visible = true;
	const intersection = new IntersectionObserver(([entry]) => {
		visible = Boolean(entry?.isIntersecting);
	});
	intersection.observe(canvas);
	const onRestored = () => {
		dirty = true;
	};
	canvas.addEventListener("webglcontextrestored", onRestored);

	/** Moves a jump on. The camera goes half of the way up with him, so a
	 * tall hat stays in view, and all of it in a close-up; grounded, his feet
	 * leave the edge he stands on and there is room over his head already. */
	function jumpOn(delta: number) {
		if (!(jumping && current)) {
			return;
		}
		current.built.shine(clock.elapsedTime);
		const lift = jumping.step(delta);
		if (lift === null) {
			jumping = null;
		}
		const up = lift ?? 0;
		const rise = up * current.built.height * turntable.scale.x;
		const follow = options.grounded ? 0 : 0.5;
		camera.position.y = view.eye() + rise * Math.max(follow, view.near());
		floor?.shade(1 - up * SHADE_LIFT);
	}

	/** Ends a jump where he stands, before he changes. */
	function endJump() {
		jumping?.stop();
		jumping = null;
		camera.position.y = view.eye();
		floor?.shade(1);
	}

	async function jump(): Promise<void> {
		const entry = current;
		if (reducedMotion || jumping || !entry) {
			return;
		}
		// A jump would leave the prop of his taunt behind.
		if (entry.head || entry.built.prop) {
			turner.spin();
			return;
		}
		if (!entry.jumps) {
			// Something to see while the clips load.
			turner.spin();
			entry.jumps = loadJump(parts.library, entry.cls, entry.pose).catch(
				() => null
			);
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

	// On a slow device he breathes less often, or holds still until he is
	// turned (pace.ts). Not in a picture that is kept: it is drawn in full.
	const pace =
		options.cutout || options.preserveDrawingBuffer || reducedMotion
			? null
			: createPace((most) => {
					renderer.setPixelRatio(Math.min(window.devicePixelRatio, most));
					frame();
				});

	/** Seconds to move him on before he is drawn, null to leave the picture. */
	function onward(gap: number, turned: boolean): number | null {
		const delta = Math.min(gap, 0.1);
		// Holding still, the same picture is not drawn over and over.
		if (reducedMotion) {
			return dirty || turned ? delta : null;
		}
		// Without him there is nothing that moves.
		if (!current) {
			return dirty ? delta : null;
		}
		// A taunt was asked for, so it plays on every device.
		if (!pace || current.reach) {
			return delta;
		}
		return pace.step(gap, dirty || turned || jumping !== null);
	}

	const clock = new THREE.Clock();
	renderer.setAnimationLoop(() => {
		const gap = clock.getDelta();
		const delta = Math.min(gap, 0.1);
		if (!visible || document.hidden || isLeaving()) {
			return;
		}
		const yaw = turner.step(delta);
		const turned = yaw !== turntable.rotation.y;
		turntable.rotation.y = yaw;
		// How far back a taunt needs the camera changes as he turns.
		if (view.step(delta) || (turned && current?.reach)) {
			aim();
		}
		const seconds = onward(gap, turned);
		if (seconds === null) {
			return;
		}
		if (current) {
			if (jumping) {
				jumpOn(seconds);
			} else {
				current.built.animate(seconds, clock.elapsedTime, pace?.holds());
			}
			effects.update(clock.elapsedTime);
		}
		dirty = false;
		effects.draw();
	});

	function release(entry: NonNullable<typeof current>) {
		effects.clear();
		entry.head?.release();
		entry.built.release();
	}

	/** How far a taunt takes him from his spot; null when he stays on it. */
	function reachOf(built: BuiltMerc, spec: MercSpec, robot: MercRobot | null) {
		return spec.act?.taunt
			? view.reachOf(built, tallOf({ cls: spec.cls, robot }))
			: null;
	}

	/** Puts a built merc on the turntable in place of the one before. */
	function show(built: BuiltMerc, spec: MercSpec, robot: MercRobot | null) {
		endJump();
		if (current) {
			release(current);
		}
		const yaw = spec.yaw ?? CLASS_YAW[spec.cls] ?? STAGE_YAW;
		const head = spec.view === "head" ? cutHead(THREE, built, yaw) : null;
		const before = view.seen();
		turntable.rotation.y = yaw;
		turntable.add(built.root);
		current = {
			built,
			cls: spec.cls,
			head,
			jumps: null,
			pose: spec.act ? "idle" : (spec.pose ?? "primary"),
			reach: head ? null : reachOf(built, spec, robot),
			robot,
			room: roomOf(spec.act?.taunt),
			unusual: false,
		};
		place();
		const shown = effects.put(spec.unusual, {
			alone: head !== null,
			eyes: eyesOf(built.streak, spec),
			head: built.head,
			height: tallOf(current),
			root: built.root,
			scale: turntable.scale.x,
		});
		if (shown) {
			current.unusual = true;
			// On a podium he keeps the size of the others.
			if (!(options.grounded || head)) {
				current.room = Math.max(current.room, shown.room ?? 0);
			}
			aim();
		}
		if (view.moveFrom(before)) {
			aim();
		}
		rest = yaw;
		turner.setYaw(yaw);
	}

	async function setMerc(spec: MercSpec): Promise<boolean> {
		token += 1;
		const mine = token;
		const live = () => !disposed && mine === token;
		options.onState?.("loading");
		try {
			const pose = spec.pose ?? "primary";
			const [{ gltf, robot }, stances, skin, act] = await parts.load(
				spec,
				pose
			);
			await untilStaying();
			if (!live()) {
				return false;
			}
			const items = (spec.items ?? []).map((item) =>
				typeof item === "string" ? { model: item } : item
			);
			const built = await buildMerc({
				act: actOf(spec.act, act, reducedMotion),
				back: spec.view === "head" ? undefined : spec.back,
				base,
				gltf,
				items,
				kit,
				load,
				pose,
				// A head moving on its cut neck would leave its own cut.
				reducedMotion: reducedMotion || spec.view === "head",
				skin,
				stances,
			});
			if (!live()) {
				built.release();
				return false;
			}
			show(built, spec, robot);
			// A page that reads the canvas back wants the effect on it.
			if (options.preserveDrawingBuffer) {
				await effects.ready();
				if (!live()) {
					return false;
				}
			}
			tellFigure();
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
			canvas.removeEventListener("webglcontextrestored", onRestored);
			turner.dispose();
			if (current) {
				release(current);
				current = null;
			}
			floor?.dispose();
			core.dispose();
		},
		jump,
		reset: () => turner.setYaw(rest),
		setCloseUp(close) {
			view.setCloseUp(close);
			aim();
		},
		setLight(light) {
			core.lighting.set(light);
			dirty = true;
		},
		setMerc,
		setPose(pose) {
			if (current && !current.head) {
				endJump();
				const before = view.seen();
				current.pose = pose;
				current.jumps = null;
				current.reach = null;
				current.room = FRAME_HEIGHT;
				current.built.pose(pose);
				place();
				if (view.moveFrom(before)) {
					aim();
				}
			}
		},
		setYaw: turner.setYaw,
		setZoom(zoom) {
			camera.zoom = zoom;
			camera.updateProjectionMatrix();
			dirty = true;
			tellFigure();
		},
		spin: turner.spin,
	};
}
