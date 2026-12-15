// Feature flag registry without zod, for client bundles (`@hype/contracts/flags`
// re-exports it next to its schemas).
//
// Every flag the code knows is listed here with a description and its
// default. The server stores only overrides (collection `feature_flags`);
// a key that is not in this list is refused.

export interface FeatureFlagDefinition {
	/** Value used while no admin has set the flag. */
	default: boolean;
	/** One line for the admin page: what switching it off hides. */
	description: string;
	/**
	 * The feature also needs something set up on the server (files, a key).
	 * The API answers false until that is there, whatever the switch says,
	 * and clients assume false until the API has answered.
	 */
	needsServer?: true;
}

export const FEATURE_FLAGS = {
	arcade: {
		default: true,
		description:
			"Casino, crates and arcade: the kill switch for every game under /arcade (Fort Fortune, the lottery, Break the Safe, giveaways, coinflips, the jackpot, Titan Farm, The Climb) and chest opening, on the website and on the game servers. Off hides their pages, their menu rows, home cards and links, and every play, open and read route answers 404; in game the casino, coinflip, jackpot, towers, bounty, farm, lottery, giveaway and chest commands act as if they did not exist and their menu rows are gone. Stored games, pots and items are kept.",
	},
	challenges: {
		default: false,
		description:
			"Challenges: the /challenges hub, challenge sets, event codes and the weekly community challenge. Off sends /challenges to /contracts and hides its menu and admin links, the event Accept challenge card, community challenge posts in the feeds and on Discord, and the player /api/challenges routes. Stored challenges and progress are kept, and challenge packs still show, start and pay out on /contracts.",
	},
	fortune: {
		default: false,
		description:
			"Fort Fortune: the arcade game of spins, builds, attacks and raids on TF2 maps. Off hides its card, its page and every /api/fortune route.",
	},
	legendsHunt: {
		default: false,
		description:
			"Defeat the 7 Legends: the season hunt of Return of the Legends. Off hides the hunt on the update page, 404s /api/legends (the admin roster routes stay), keeps the legend robots off the game servers and ignores legend damage. Stored legends and damage are kept. Keep it off until the owner confirms the seven players.",
	},
	wardrobe: {
		default: true,
		description:
			"The Wardrobe: stances, taunts, animated avatars and unusual effects bought with credits.",
	},
	hudBuilder: {
		default: true,
		description:
			"The TF2 HUD builder at /hud. Shown only while the server has TF2's HUD files (TF2_HUD_BASE_DIR).",
		needsServer: true,
	},
	exchangeWithdrawals: {
		default: true,
		description:
			"Metal withdrawals: players turn gems into TF2 Refined Metal in the Withdraw metal tab on /gems. Off hides that tab and refuses new withdrawals (403 WITHDRAWALS_PAUSED). Orders already placed stay in the player's orders and history, and staff still deliver, fail or refund them from the order queue.",
	},
} as const satisfies Record<string, FeatureFlagDefinition>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;

/** Every registered key, in registry order. */
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

/** `{ [key]: boolean }` for every registered flag (`GET /api/core/flags`). */
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const isFeatureFlagKey = (key: unknown): key is FeatureFlagKey =>
	typeof key === "string" && Object.hasOwn(FEATURE_FLAGS, key);

/** The registry defaults, used when nothing is stored (and by clients before the first read). */
export function defaultFeatureFlags(): FeatureFlags {
	return Object.fromEntries(
		FEATURE_FLAG_KEYS.map((key) => [key, FEATURE_FLAGS[key].default])
	) as FeatureFlags;
}

/**
 * The registry defaults overlaid with an answer of `GET /api/core/flags`: a
 * flag the answer does not hold (older server, failed read) keeps its default.
 */
export function overlayFeatureFlags(data: unknown): FeatureFlags {
	const flags = defaultFeatureFlags();
	if (data === null || typeof data !== "object") {
		return flags;
	}
	for (const key of FEATURE_FLAG_KEYS) {
		const value = (data as Record<string, unknown>)[key];
		if (typeof value === "boolean") {
			flags[key] = value;
		}
	}
	return flags;
}

/** True for a flag that also needs something set up on the server. */
export const flagNeedsServer = (key: FeatureFlagKey): boolean =>
	(FEATURE_FLAGS[key] as FeatureFlagDefinition).needsServer === true;

/**
 * What a client assumes before `GET /api/core/flags` has answered (and when
 * it fails): the registry defaults, except that a feature which needs the
 * server's setup is off until the server says it is there.
 */
export function unansweredFeatureFlags(): FeatureFlags {
	return Object.fromEntries(
		FEATURE_FLAG_KEYS.map((key) => [
			key,
			FEATURE_FLAGS[key].default && !flagNeedsServer(key),
		])
	) as FeatureFlags;
}

/** One flag as the admin page lists it (`GET /api/admin/flags`). */
export interface AdminFeatureFlag<D = string> {
	default: boolean;
	description: string;
	enabled: boolean;
	key: FeatureFlagKey;
	/** Null while the flag was never set (the default applies). */
	updatedAt: D | null;
	updatedBy: string | null;
}
