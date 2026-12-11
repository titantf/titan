// The building blocks the unusual effects draw with: a seeded random, soft
// sprites painted once, additive glow, and a particle emitter. Soft
// particles are drawn from these sprites, never from a new gradient or
// shadowBlur per particle, which is slow.

import { paintedCanvas, softDisc } from "./canvas";

export const TAU = Math.PI * 2;

/** A seeded random number between a and b, so a still frame is the same on
 * every visit. */
export function seededBetween(seed: number): (a: number, b: number) => number {
	// biome-ignore-start lint/suspicious/noBitwiseOperators: xorshift32 needs 32-bit integer shifts and xor
	let state = seed >>> 0 || 1;
	const next = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return ((state >>> 0) % 100_000) / 100_000;
	};
	// biome-ignore-end lint/suspicious/noBitwiseOperators: end of xorshift32
	return (a, b) => a + next() * (b - a);
}

const sprites = new Map<string, HTMLCanvasElement>();

function cachedSprite(
	key: string,
	paint: () => HTMLCanvasElement
): HTMLCanvasElement {
	let sprite = sprites.get(key);
	if (!sprite) {
		sprite = paint();
		sprites.set(key, sprite);
	}
	return sprite;
}

/** A soft round blob, painted once per colour. */
export function blob(
	inner: string,
	mid: string,
	outer: string
): HTMLCanvasElement {
	return cachedSprite(`${inner}|${mid}|${outer}`, () =>
		softDisc(64, [
			[0, inner],
			[0.45, mid],
			[1, outer],
		])
	);
}

/** Draws a blob sprite at (x, y) with radius r; skips one too faint or
 * too small to see. */
export function drawBlob(
	ctx: CanvasRenderingContext2D,
	sprite: HTMLCanvasElement,
	x: number,
	y: number,
	r: number,
	alpha: number
): void {
	if (alpha <= 0.01 || r <= 0.5) {
		return;
	}
	ctx.globalAlpha = Math.min(1, alpha);
	ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
}

/** The TF2 logo: a disc cut by a cross, with a round hole in the middle. */
export function logoSprite(): HTMLCanvasElement {
	return cachedSprite("tf-logo", () =>
		paintedCanvas(96, (ctx) => {
			ctx.translate(48, 48);
			ctx.fillStyle = "#2a1d14";
			ctx.beginPath();
			ctx.arc(0, 0, 46, 0, TAU);
			ctx.fill();
			ctx.fillStyle = "#e8853d";
			ctx.beginPath();
			ctx.arc(0, 0, 40, 0, TAU);
			ctx.fill();
			ctx.fillStyle = "#2a1d14";
			ctx.fillRect(-46, -6, 92, 12);
			ctx.fillRect(-6, -46, 12, 92);
			ctx.beginPath();
			ctx.arc(0, 0, 19, 0, TAU);
			ctx.fill();
			ctx.fillStyle = "rgba(255, 233, 190, 0.35)";
			ctx.beginPath();
			ctx.arc(-6, -10, 30, Math.PI * 1.05, Math.PI * 1.55);
			ctx.lineTo(-6, -10);
			ctx.fill();
		})
	);
}

/** Runs `draw` with additive blending, then puts the blend and the alpha
 * back to normal. */
export function glowing(ctx: CanvasRenderingContext2D, draw: () => void) {
	ctx.globalCompositeOperation = "lighter";
	draw();
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = "source-over";
}

/** A particle that lives `max` seconds. */
export interface Particle {
	life: number;
	max: number;
}

export interface Emitter<T extends Particle> {
	/** The live particles, oldest first. */
	readonly parts: readonly T[];
	/** Spawns this step's new particles, ages every particle by dt and moves
	 * it, then drops the ones past their life. */
	step: (dt: number, move: (part: T, dt: number) => void) => void;
}

/** Spawns `rate` particles a second, steady whatever the frame rate. */
export function emitter<T extends Particle>(
	rate: number,
	spawn: () => T
): Emitter<T> {
	const parts: T[] = [];
	let carry = 0;
	return {
		parts,
		step(dt, move) {
			carry += dt * rate;
			for (; carry >= 1; carry -= 1) {
				parts.push(spawn());
			}
			for (const part of parts) {
				part.life += dt;
				move(part, dt);
			}
			let [oldest] = parts;
			while (oldest && oldest.life > oldest.max) {
				parts.shift();
				[oldest] = parts;
			}
		},
	};
}
