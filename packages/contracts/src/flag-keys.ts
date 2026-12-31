// The feature flags' names and defaults, apart from ./flag-registry: the site's
// navigation needs these on every page, and only the admin page needs the
// descriptions. A new flag gets its default here and its description there.
//
// Pure data and functions: web, native and the server import this file.

/** The value of each flag while no admin has set it, in registry order. */
export const FEATURE_FLAG_DEFAULTS = {
	challengeNow: true,
	crossServerChat: true,
	botOrders: true,
	botWithdrawals: true,
	wearLoadouts: true,
	mine: false,
	fishing: false,
	auctions: false,
	houseAuctions: false,
	liveTrades: false,
	bingo: false,
	roulette: false,
	blackjack: false,
	poker: false,
	crash: false,
	rhythm: false,
	mines: false,
	plinko: false,
	slide: false,
	mentionSoundSkype: true,
	mentionSoundTeams: true,
	mentionSoundDiscord: true,
	mentionSoundWhatsapp: true,
	mentionSoundTelegram: true,
	mentionSoundSlack: true,
	mentionSoundMsn: true,
	mentionSoundIcq: true,
	mentionSoundSteam: true,
} as const satisfies Record<string, boolean>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAG_DEFAULTS;

/** Every registered key, in registry order. */
export const FEATURE_FLAG_KEYS = Object.keys(
	FEATURE_FLAG_DEFAULTS
) as FeatureFlagKey[];

/** `{ [key]: boolean }` for every registered flag (`GET /api/core/flags`). */
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const isFeatureFlagKey = (key: unknown): key is FeatureFlagKey =>
	typeof key === "string" && Object.hasOwn(FEATURE_FLAG_DEFAULTS, key);

/** The registry defaults, used when nothing is stored (and by clients before the first read). */
export function defaultFeatureFlags(): FeatureFlags {
	return { ...FEATURE_FLAG_DEFAULTS };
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
