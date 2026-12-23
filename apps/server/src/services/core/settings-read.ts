// How the settings pages read a stored profile: the profile itself, and its site
// and game settings with the defaults a missing value stands for.
import { DomainError } from "@hype/contracts/errors";
import { ProfileModel } from "@hype/db";

import { isFilledIn } from "./player-settings";

export async function loadSettings(userId: string) {
	const profile = await ProfileModel.findOne({ userId })
		.select("+secretKey")
		.lean();
	if (!profile) {
		throw new DomainError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

/**
 * Lean read of the site settings: a profile saved before "Full width" (9 Dec
 * 2026) has no such field and may still hold the dropped `boxed`, which is
 * left out so boxed players get the default width.
 */
export function customizationOf<T extends { fullWidth?: boolean }>(
	settings: T | null | undefined
) {
	const { boxed: _dropped, ...rest } = (settings ?? {}) as T & {
		boxed?: unknown;
	};
	return { ...rest, fullWidth: settings?.fullWidth ?? false };
}

/**
 * The game settings as stored. MvM auto-upgrade has no database default: it is
 * on until the player turns it off (#1327), so a missing value reads as on.
 */
export function gameOf(profile: Awaited<ReturnType<typeof loadSettings>>) {
	const stored = profile.gameSettings;
	return {
		...stored,
		mvmAutoUpgrade:
			isFilledIn(profile, "mvmAutoUpgrade") || stored?.mvmAutoUpgrade !== false,
		// Only a choice is stored for these, so a missing value reads as the
		// default: the side panel on Auto (#1419), the choices of #1494 and #416, the
		// upgrade order (#1327) and the pet (#419).
		buildingHats: stored?.buildingHats ?? true,
		footprints: stored?.footprints ?? 0,
		killstreakAmount: stored?.killstreakAmount ?? 0,
		killstreakEffect: stored?.killstreakEffect ?? 0,
		killstreakSheen: stored?.killstreakSheen ?? 0,
		mvmUpgradeOrder: stored?.mvmUpgradeOrder ?? "",
		petDye: stored?.petDye ?? 0,
		petName: stored?.petName ?? "",
		petSkin: stored?.petSkin ?? 0,
		petType: stored?.petType ?? 0,
		saySounds: stored?.saySounds ?? true,
		saySoundsChat: stored?.saySoundsChat ?? true,
		sidePanel: stored?.sidePanel ?? 1,
		skinWeapons: stored?.skinWeapons ?? true,
		sprayRulesSeen: stored?.sprayRulesSeen ?? false,
		tradeAds: stored?.tradeAds ?? true,
	};
}
