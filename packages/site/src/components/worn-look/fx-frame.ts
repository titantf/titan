// How a flat picture of one of TF2's effects is framed and played: seen from
// the front and a little from above, on a clear canvas. How big an effect is
// differs a lot, so it plays a few seconds unseen first and the picture is
// framed round what it drew. For an item's backdrop (apps/web,
// unusual-backdrop-stage.ts) and an avatar (flair/unusual-particles.ts).
import { effectGroupOf } from "@hype/contracts/wardrobe-tf2";
import { createPace, isLeaving } from "@hype/tf-stage";
import {
	type InstancedBufferGeometry,
	type Mesh,
	type Object3D,
	OrthographicCamera,
	SRGBColorSpace,
	Vector3,
	WebGLRenderer,
} from "three";

import type { Effect, EffectOptions } from "./fx-player";

/** Seconds an effect has already played when it is first measured. */
const WARM = 3;
/** It is measured this often, this many seconds apart. */
const LOOKS = 8;
const LOOK_EVERY = 0.4;
/** A few effects draw nothing at first: they get this many looks. */
const PATIENCE = 40;
/** The part of the sprites left out on each side: a few always stray. */
const STRAY = 0.04;
/** How much of a sprite's half size counts: its edges are clear. */
const SOLID = 0.7;
/** A sprite fainter than this isn't measured. */
const FAINT = 0.05;
/**
 * A sprite further from the middle than this many metres isn't measured: some
 * taunts throw parts that fall for ever, where in game the ground stops them.
 */
const FAR = 4;
/** A small picture needs no more than 30 pictures a second. */
const FRAME_SECONDS = 1 / 30;
/** How far above the front the camera stands, radians. */
const TILT = 0.2;
const DISTANCE = 50;

interface Span {
	max: number;
	min: number;
}

/** The span that holds nearly all of the given ends. */
function spanOf(lows: number[], highs: number[]): Span {
	lows.sort((a, b) => a - b);
	highs.sort((a, b) => a - b);
	const out = Math.floor(lows.length * STRAY);
	return { max: highs.at(-1 - out) ?? 1, min: lows[out] ?? -1 };
}

/** The number nearly all of the others stay under. */
function upperOf(all: number[]): number {
	all.sort((a, b) => a - b);
	return all[Math.floor(all.length * 0.95)] ?? 0;
}

/**
 * How effect `id` is loaded for a picture: a taunt's effect stands on the
 * ground, and what it throws lands there.
 */
export const effectOptions = (id: number): EffectOptions => ({
	body: effectGroupOf(id) === "taunt" ? [] : null,
});

/** Where the effect draws, in the camera's plane; null when it draws nothing. */
function measure(effect: Effect, camera: OrthographicCamera) {
	const left: number[] = [];
	const right: number[] = [];
	const bottom: number[] = [];
	const top: number[] = [];
	const halves: number[] = [];
	const at = new Vector3();
	const look = (node: Object3D) => {
		if (!(node as Mesh).isMesh) {
			return;
		}
		const geometry = (node as Mesh).geometry as InstancedBufferGeometry;
		const place = geometry.getAttribute("iPos");
		const color = geometry.getAttribute("iColor");
		const misc = geometry.getAttribute("iMisc");
		for (let i = 0; i < geometry.instanceCount; i += 1) {
			if (color.getW(i) < FAINT) {
				continue;
			}
			at.set(place.getX(i), place.getY(i), place.getZ(i));
			if (at.length() > FAR) {
				continue;
			}
			at.applyMatrix4(camera.matrixWorldInverse);
			const half = Math.abs(misc.getX(i)) * SOLID;
			halves.push(half);
			left.push(at.x - half);
			right.push(at.x + half);
			bottom.push(at.y - half);
			top.push(at.y + half);
		}
	};
	let time = WARM;
	for (let i = 0; i < (left.length > 0 ? LOOKS : PATIENCE); i += 1) {
		time = WARM + i * LOOK_EVERY;
		effect.update(time);
		effect.group.traverse(look);
	}
	return left.length > 0
		? {
				half: upperOf(halves),
				time,
				x: spanOf(left, right),
				y: spanOf(bottom, top),
			}
		: null;
}

/** The clear canvas an effect is drawn on, or null without WebGL. */
export function createRenderer(): WebGLRenderer | null {
	try {
		const renderer = new WebGLRenderer({
			alpha: true,
			powerPreference: "low-power",
			premultipliedAlpha: true,
		});
		renderer.setClearColor(0x00_00_00, 0);
		renderer.outputColorSpace = SRGBColorSpace;
		return renderer;
	} catch {
		return null;
	}
}

/**
 * A camera on the effect and `fit`, which fits the whole effect in a picture
 * `aspect` times as wide as it is high, `room` times as large as the effect,
 * and gives back how large a large sprite is then, as part of the height.
 * `time` is the second the effect is at then. Null when it draws nothing.
 */
export function frameEffect(effect: Effect) {
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, DISTANCE * 2);
	camera.position.set(0, Math.sin(TILT) * DISTANCE, Math.cos(TILT) * DISTANCE);
	camera.lookAt(0, 0, 0);
	camera.updateMatrixWorld(true);
	const size = measure(effect, camera);
	if (!size) {
		return null;
	}
	const { half, time, x, y } = size;
	const middleX = (x.min + x.max) / 2;
	const middleY = (y.min + y.max) / 2;
	const fit = (aspect: number, room = 1) => {
		const high =
			room * Math.max((y.max - y.min) / 2, (x.max - x.min) / 2 / aspect);
		camera.left = middleX - high * aspect;
		camera.right = middleX + high * aspect;
		camera.top = middleY + high;
		camera.bottom = middleY - high;
		camera.updateProjectionMatrix();
		return half / high;
	};
	return { camera, fit, time };
}

/**
 * Moves an effect on from second `from` and draws it, until the answer is
 * called. On a slow device less often, or not at all (tf-stage pace.ts), and
 * not on a page the player leaves (tf-stage leaving.ts).
 */
export function keepPlaying(
	effect: Effect,
	draw: () => void,
	from: number
): () => void {
	const pace = createPace();
	let frame = 0;
	let last = 0;
	let time = from;
	/** Seconds the effect is behind. */
	let owed = 0;
	const tick = (now: number) => {
		frame = window.requestAnimationFrame(tick);
		if (isLeaving()) {
			// The wait is not a slow frame.
			last = 0;
			return;
		}
		// A tab that was hidden goes on where it was: a step is short.
		owed += pace.step(last === 0 ? 0 : (now - last) / 1000, false) ?? 0;
		last = now;
		if (owed < FRAME_SECONDS - 0.002) {
			return;
		}
		time += owed;
		owed = 0;
		effect.update(time);
		draw();
	};
	frame = window.requestAnimationFrame(tick);
	return () => window.cancelAnimationFrame(frame);
}
