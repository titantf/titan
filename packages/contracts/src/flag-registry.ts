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
}

export const FEATURE_FLAGS = {
	crossServerChat: {
		default: true,
		description:
			"Cross-server chat: every public chat line in game goes to all Titan servers and the website's Global channel, shown there after a grey (place - server) tag. Team chat and commands stay local, and bans, gags and mutes stop a player's lines on every server. Off keeps public lines on their own server; !gc still sends one line everywhere.",
	},
	botWithdrawals: {
		default: true,
		description:
			"The trade bot sends the metal withdrawals staff approved for it, once the server is set up for that. Off stops the bot at once: nothing is approved, handed out or sent. Offers already sent are followed to their end, and staff still deliver by hand.",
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
