/**
 * The shape the battle pass visuals read. Engineering's /battlepass API
 * matches it; `season` is structurally a SeasonLook (components/seasons).
 */

export type PassRewardKind =
	| "credits"
	| "crate"
	| "flair"
	| "wardrobe"
	| "xpBoost"
	| "badge";

export interface PassReward {
	amount?: number | null;
	/** Optional picture URL. */
	image?: string | null;
	kind: PassRewardKind;
	/** "500 credits", "Party Hat" */
	name: string;
	/** Item rarity if any (qualityColor in packages/contracts/src/items.ts). */
	quality?: string | null;
}

export interface PassTier {
	/** Rewards auto-pay; "claimed" means paid. */
	claimedFree: boolean;
	claimedPremium: boolean;
	free: PassReward | null;
	premium: PassReward | null;
	/** 1..50 */
	tier: number;
}

export interface PassData {
	/** Owns premium (Titan+ or bought). */
	premium: boolean;
	premiumPriceCredits: number;
	/** Structurally SeasonLook-compatible. */
	season: { number: number; name: string; startsAt: string; endsAt: string };
	/** Current tier reached (0..50). */
	tier: number;
	tiers: PassTier[];
	viaTitanPlus: boolean;
	xpIntoTier: number;
	xpPerTier: number;
}
