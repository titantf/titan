// The Auto seed and welcome boost numbers are saved whole, so a page that was
// opened before somebody else's change would put all the old ones back. The
// page sends the numbers it started from, and a save that started from others
// is refused.
import { isDeepStrictEqual } from "node:util";
import type { AutoSeedRules } from "@hype/contracts/auto-seed";
import type { WelcomeBoostRules } from "@hype/contracts/welcome-boost";

import { HttpError } from "../../lib/http";
import { getServersConfig } from "./discord";

/** The numbers a page started from; what is left out is not checked. */
export interface RulesBefore {
	autoSeed?: AutoSeedRules;
	welcomeBoost?: WelcomeBoostRules;
}

/** Throws a 409 when the stored numbers are not the ones in `was` any more. */
export async function assertRulesUnchanged(
	was: RulesBefore | undefined
): Promise<void> {
	if (!was) {
		return;
	}
	const now = await getServersConfig();
	const moved = (["autoSeed", "welcomeBoost"] as const).some(
		(key) => was[key] && !isDeepStrictEqual(was[key], now[key])
	);
	if (moved) {
		throw new HttpError(
			409,
			"CONFIG_CHANGED",
			"Somebody changed these settings since you opened this page. Look at the new values, then save again."
		);
	}
}
