/**
 * The maths of the chest reel (pure; unit-tested, no React). The reel is a
 * strip of item tiles that slides left and stops with the won item under the
 * marker in the middle. It shows the result; it never decides it.
 */
import { ITEM_QUALITIES } from "@hype/contracts/items";

import { hash32 } from "@/components/arcade/climb/rng";

/** Tile size and gap of the strip, in px. The phone uses the small size. */
export const REEL_TILE = { lg: 120, sm: 88 } as const;
export const REEL_GAP = 8;

/** Position of the won item in the strip: late, so plenty of tiles roll past first. */
export const REEL_LAND_INDEX = 33;
/** Tiles after the won item, so the strip never runs out at the right edge. */
const REEL_TAIL = 6;

/** How long the roll takes, and its curve: fast, then a long slow finish. */
export const REEL_DURATION_MS = 5600;
const REEL_CURVE = [0.1, 0.72, 0.1, 1] as const;
export const REEL_EASING = `cubic-bezier(${REEL_CURVE.join(", ")})`;

/** Ticks closer together than this are dropped: they would blur into a buzz. */
const MIN_TICK_GAP_MS = 60;

export interface ReelItem {
	image: string;
	itemId: string;
	name: string;
	quality: string;
}

export interface ReelTile<T extends ReelItem> {
	item: T;
	/** Unique in the strip (an item can appear many times). */
	key: string;
	won: boolean;
}

/**
 * The strip for one opening: filler tiles with the won item at
 * `REEL_LAND_INDEX`. With no fillers (the reel request failed) the won item
 * is shown alone and the caller skips the roll.
 */
export function buildStrip<T extends ReelItem>(
	fillers: T[],
	won: T
): ReelTile<T>[] {
	if (fillers.length === 0) {
		return [{ item: won, key: "won", won: true }];
	}
	const length = REEL_LAND_INDEX + 1 + REEL_TAIL;
	return Array.from({ length }, (_, index) => {
		if (index === REEL_LAND_INDEX) {
			return { item: won, key: "won", won: true };
		}
		const item = fillers[index % fillers.length] as T;
		return { item, key: `${index}-${item.itemId}`, won: false };
	});
}

/**
 * A number in [-1, 1] from an id, the same every time for the same id: where
 * inside the won tile the marker stops, so two openings do not stop on the
 * exact same pixel, and a re-render never moves a reel that has stopped.
 */
export function jitterOf(id: string): number {
	// FNV-1a of the id, 0 .. 2^32 - 1, mapped to -1 .. 1
	return (hash32(id) / 4_294_967_295) * 2 - 1;
}

/**
 * How far the strip slides left, in px, so that the marker (the middle of
 * the viewport) ends over the won tile. `jitter` in [-1, 1] moves the stop
 * point inside the tile, never onto its edge (38% of the tile each way).
 */
export function landingOffset(input: {
	gap: number;
	jitter: number;
	landIndex: number;
	tile: number;
	viewport: number;
}): number {
	const { gap, jitter, landIndex, tile, viewport } = input;
	const centre = landIndex * (tile + gap) + tile / 2;
	const nudge = Math.max(-1, Math.min(1, jitter)) * tile * 0.38;
	return Math.round(centre + nudge - viewport / 2);
}

/** One coordinate of the reel's curve at `t` (0 .. 1), from its two handles. */
const bezier = (first: number, second: number, t: number): number =>
	3 * (1 - t) ** 2 * t * first + 3 * (1 - t) * t ** 2 * second + t ** 3;

/** The share of the time (0 .. 1) after which the reel has gone `progress`. */
function timeAt(progress: number): number {
	const [x1, y1, x2, y2] = REEL_CURVE;
	// The curve only rises, so halving the range finds the point.
	let low = 0;
	let high = 1;
	for (let step = 0; step < 24; step += 1) {
		const middle = (low + high) / 2;
		if (bezier(y1, y2, middle) < progress) {
			low = middle;
		} else {
			high = middle;
		}
	}
	return bezier(x1, x2, high);
}

/**
 * When the reel ticks, in ms from the start of the roll: each time the marker
 * passes from one tile to the next. The first tiles race by, so ticks too
 * close to the one before are left out.
 */
export function tickTimes(input: {
	gap: number;
	/** How far the strip slides (`landingOffset`). */
	offset: number;
	tile: number;
	viewport: number;
}): number[] {
	const { gap, offset, tile, viewport } = input;
	const step = tile + gap;
	const times: number[] = [];
	if (offset <= 0) {
		return times;
	}
	const start = viewport / 2;
	// The middle of the gap before tile `index`.
	for (
		let index = Math.floor((start + gap / 2) / step) + 1;
		index * step - gap / 2 < start + offset;
		index += 1
	) {
		const progress = (index * step - gap / 2 - start) / offset;
		const at = Math.round(timeAt(progress) * REEL_DURATION_MS);
		if (at - (times.at(-1) ?? Number.NEGATIVE_INFINITY) >= MIN_TICK_GAP_MS) {
			times.push(at);
		}
	}
	return times;
}

const RANK = new Map<string, number>(
	ITEM_QUALITIES.map((quality, index) => [quality.toLowerCase(), index])
);

/** Position of a quality in the rarity order; unknown ones rank lowest. */
export const qualityRank = (quality: string): number =>
	RANK.get(quality.toLowerCase()) ?? -1;

const extraOf = (pull: { unusual?: unknown; upgraded: boolean }): number =>
	(pull.unusual ? 2 : 0) + (pull.upgraded ? 1 : 0);

/**
 * The opening to feature when several chests were opened at once: the rarest
 * item; among equals an Unusual title (#1449), then an upgraded one, then the
 * first.
 */
export function bestPull<
	R extends { item: { quality: string }; unusual?: unknown; upgraded: boolean },
>(results: R[]): R | undefined {
	let best: R | undefined;
	for (const result of results) {
		if (!best) {
			best = result;
			continue;
		}
		const rank = qualityRank(result.item.quality);
		const bestRank = qualityRank(best.item.quality);
		if (
			rank > bestRank ||
			(rank === bestRank && extraOf(result) > extraOf(best))
		) {
			best = result;
		}
	}
	return best;
}
