import type { ReactNode } from "react";

import { ITEM_QUALITIES, normalizeQuality } from "@/lib/items";

export interface UnboxItem {
	/** E.g. "UP" for an upgraded item. */
	badge?: ReactNode;
	/** The caller renders the item picture (ItemImage / ItemTile art). */
	image: ReactNode;
	key: string;
	/** Accessible extra, optional. */
	label?: string;
	name: string;
	/** E.g. copy the preview command. */
	onClick?: () => void;
	/** Rarity name, drives colour and sound. */
	quality: string;
}

/** Position on the rarity ladder (Common 0 ... Titanium 10); unknown is Common. */
export function rarityRank(quality: string | null | undefined): number {
	const q = normalizeQuality(quality);
	return q ? ITEM_QUALITIES.indexOf(q) : 0;
}

const EPIC = ITEM_QUALITIES.indexOf("Epic");
const SACRED = ITEM_QUALITIES.indexOf("Sacred");

/** 0 low (Common..Rare), 1 high (Epic..Mythic), 2 top (Sacred and up). */
export function revealTier(quality: string | null | undefined): 0 | 1 | 2 {
	const rank = rarityRank(quality);
	if (rank >= SACRED) {
		return 2;
	}
	return rank >= EPIC ? 1 : 0;
}

/** Ascending by rarity, so the best comes out last. Stable within a rarity. */
export function sortForReveal<T extends { quality: string }>(
	items: readonly T[]
): T[] {
	return items
		.map((item, i) => ({ i, item, rank: rarityRank(item.quality) }))
		.sort((a, b) => a.rank - b.rank || a.i - b.i)
		.map((x) => x.item);
}

/** The rarest item (the last one to come out), or null for an empty haul. */
export function bestOf<T extends { quality: string }>(
	items: readonly T[]
): T | null {
	return sortForReveal(items).at(-1) ?? null;
}

/** Cards that turn over one by one; a bigger haul ripples the rest first. */
export const SOLO_FLIPS = 12;

export interface CrateTiming {
	/** When the lid blows (-1: it does not, the crate just gives way). */
	burst: number;
	/** When the cards are dealt out. */
	cards: number;
	/** When the crate knocks (ms from the stage mounting). */
	knocks: readonly number[];
}

/** The crate act: three knocks, closer together and harder each time. */
export const CRATE_TIMING: CrateTiming = {
	burst: 2240,
	cards: 2880,
	knocks: [520, 1180, 1700],
};
/** Reduced motion / Quiet: the crate glows, then simply gives way. */
export const CALM_CRATE_TIMING: CrateTiming = {
	burst: -1,
	cards: 700,
	knocks: [],
};

/** Pause after a flip before the next card, by tier. */
const GAP = [380, 640, 1000] as const;
/** The beat a card is held, lit, before it turns, by tier. */
const CHARGE = [0, 360, 820] as const;
/** How long the last card is admired before the haul settles, by tier. */
const HOLD = [520, 900, 1700] as const;
/** A flip takes about this long (reveal-card CSS). */
export const FLIP_MS = 560;

export interface SoloFlip {
	/** When the card starts its held, lit beat (-1: no beat). */
	chargeAt: number;
	/** When it turns over. */
	flipAt: number;
}

export interface RevealPlan {
	/** Cards 0..bulk-1 (the commonest) turn over together in a fast ripple. */
	bulk: number;
	bulkAt: number;
	/** Ms between neighbours in the ripple (the card's CSS delay is i * step). */
	rippleStep: number;
	/** When the haul has settled into the results grid. */
	settleAt: number;
	/** The remaining cards, in order, the best last. */
	solo: SoloFlip[];
}

const clamp = (v: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, v));

/** How long the cards take to be dealt out face down. */
export const dealMs = (n: number) => 380 + Math.min(n, 18) * 35;

/**
 * The reveal, in ms from the cards being dealt. `qualities` is in reveal
 * order (sortForReveal). Up to SOLO_FLIPS cards turn one by one; beyond that
 * the commonest ripple over together first, so the drama is kept for the
 * best twelve, the very best last.
 */
export function planReveal(
	qualities: readonly string[],
	{ calm = false }: { calm?: boolean } = {}
): RevealPlan {
	const n = qualities.length;
	if (n === 0) {
		return { bulk: 0, bulkAt: 0, rippleStep: 0, settleAt: 0, solo: [] };
	}
	if (calm) {
		// Everything fades in at once; the best a beat later.
		const flipAt = n > 1 ? 520 : 200;
		return {
			bulk: n - 1,
			bulkAt: 200,
			rippleStep: 0,
			settleAt: flipAt + 400,
			solo: [{ chargeAt: -1, flipAt }],
		};
	}
	const soloCount = Math.min(n, SOLO_FLIPS);
	const bulk = n - soloCount;
	const bulkAt = dealMs(n);
	let t = bulkAt;
	let rippleStep = 0;
	if (bulk > 0) {
		rippleStep = clamp(Math.round(900 / bulk), 6, 45);
		t += bulk * rippleStep + 320;
	}
	const solo: SoloFlip[] = [];
	let lastTier: 0 | 1 | 2 = 0;
	for (let j = bulk; j < n; j += 1) {
		const tier = revealTier(qualities[j]);
		const charge = CHARGE[tier];
		solo.push({ chargeAt: charge ? t : -1, flipAt: t + charge });
		t += charge + GAP[tier];
		lastTier = tier;
	}
	const last = solo.at(-1)?.flipAt ?? t;
	return { bulk, bulkAt, rippleStep, settleAt: last + HOLD[lastTier], solo };
}
