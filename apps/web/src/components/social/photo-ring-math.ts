// The photo ring's numbers (post-photos.tsx): its feel, the card and ring
// size for a column, where each card sits at a turn, and the cards' shape.
// Adapted from Bencho's Carousel block (bencho.dev/blocks/carousel, by
// Lorenzo Cabra, MIT).
import type { PostAttachment } from "./types";

/* how much smaller the back of the ring is (0..150, 100 = half size) */
export const DEPTH = 80;
/* drift at rest, 0..100 */
export const FLOAT = 15;
/* how deep the pointer presses, 0..100 */
export const SINK = 50;
/* how quickly a throw lands, 0..100 */
export const SETTLE = 50;
export const CORNER = 16;

/* px of drag that turn the ring one place */
export const PULL = 140;
/* how far ahead of the release a throw looks (ms), and how many it may skip */
export const TOSS = 150;
export const MOST = 2;
export const BASE_MS = 620;
/* a pointer that moved less than this was a tap */
export const TAP = 6;

/* every card at its own angle, no pattern to spot */
export const ANGLE = [-3.2, 2.2, -1.2, 2.9, 1.4, -2.4, 0.8, -1.8];
/* drift periods, awkward so no two cards move together */
export const PERIOD = [4.7, 5.9, 6.7, 5.3, 7.1, 6.1, 4.9, 6.3];

export const clamp = (v: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const quartOut = (t: number) => 1 - (1 - t) ** 4;
/** Index on a ring of n, for any whole (or negative) turn. */
export const wrap = (i: number, n: number) => ((i % n) + n) % n;

export const stillness = () =>
	typeof window !== "undefined" &&
	Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export interface Geometry {
	cardH: number;
	cardW: number;
	lean: number;
	orbit: number;
	stageH: number;
}

/** Card and ring size for a column `width` px wide. */
export function geometryFor(width: number, ratio: number): Geometry {
	const cardW = Math.round(Math.min(width * 0.62, 380));
	const cardH = Math.round(cardW * ratio);
	const lean = Math.round(cardH * 0.14);
	// The widest a side card reaches stays inside the column.
	const orbit = Math.max(40, width / 2 - cardW * 0.42);
	return { cardH, cardW, lean, orbit, stageH: cardH + lean + 14 };
}

export interface Spot {
	s: number;
	x: number;
	y: number;
	z: number;
}

/**
 * Where card `i` sits when the ring is at `turn`. `f` is 1 at the front and
 * 0 at the back and drives size, lean and paint order together. The turn is
 * never wrapped: a modulo would send a card the long way round at the seam.
 */
export function spotOf(i: number, turn: number, n: number, g: Geometry): Spot {
	const th = (i - turn) * ((Math.PI * 2) / n);
	const f = (Math.cos(th) + 1) / 2;
	// Two cards on a ring would hide one straight behind the other, so the
	// back card swings out to a side instead (the side it left by).
	const x = n === 2 ? Math.sin(th / 2) * g.orbit : Math.sin(th) * g.orbit;
	return {
		s: mix(1 - DEPTH / 200, 1, f),
		x,
		y: -(1 - f) * g.lean,
		z: Math.round(f * 100),
	};
}

export function place(el: HTMLElement, sp: Spot, angle: number) {
	el.style.transform = `translate(-50%, -50%) translate(${sp.x.toFixed(2)}px, ${sp.y.toFixed(2)}px) rotate(${angle}deg) scale(${sp.s.toFixed(4)})`;
	el.style.zIndex = String(sp.z);
}

/** The cards' shared shape: the photos' middle ratio, kept to 16:9..5:4. */
export function ratioOf(photos: PostAttachment[]): number {
	const ratios = photos
		.map((p) => (p.width > 0 && p.height > 0 ? p.height / p.width : 0.5625))
		.sort((a, b) => a - b);
	return clamp(ratios[Math.floor(ratios.length / 2)] ?? 0.5625, 0.5625, 0.8);
}

/** A photo's text alternative: its own alt, or its place in the set. */
export function photoAlt(photo: PostAttachment, i: number, n: number) {
	return photo.alt?.trim() || `Photo ${i + 1} of ${n}`;
}
