// The "New" marks of the settings menu in game (#3001): which settings are new
// to a player, and `player.settings.seen` once they opened a section. The rule,
// the ids and the seen list are the website's (titan#2914), so a mark that goes
// away in one place is gone in the other.
import {
	isNewSince,
	joinedSince,
	settingMarkId,
} from "@hype/contracts/new-marks";
import { playerSettingsFor } from "@hype/contracts/player-settings";
import { settingDates } from "@hype/contracts/setting-dates";
import { ProfileModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { playerSettingsSeen } from "@hype/game-contract";

import { addSeenBadges, seenBadgesOf } from "../../core/seen-badges";
import { registerEvent } from "../core/registry";

const inGame = new Set<string>(playerSettingsFor("game").map(({ key }) => key));

/** The settings of the menu in game that have a day, by key. */
const DATED: ReadonlyMap<string, { id: string; since: string }> = new Map(
	settingDates()
		.filter(({ key }) => inGame.has(key))
		.map(({ key, since }) => [key, { id: settingMarkId(key), since }])
);

/** The keys of the settings that are new to this player and not seen yet. */
export async function newSettingsOf(
	steamId: string,
	now = Date.now()
): Promise<string[]> {
	const profile = await ProfileModel.findOne({ steamId })
		.select({ createdAt: 1, seenBadges: 1 })
		.lean();
	if (!profile) {
		return [];
	}
	const start = joinedSince(isoOrNull(profile.createdAt));
	const seen = new Set(seenBadgesOf(profile));
	return [...DATED]
		.filter(
			([, { id, since }]) => isNewSince(since, start, now) && !seen.has(id)
		)
		.map(([key]) => key);
}

export function registerNewSettings(): void {
	registerEvent(playerSettingsSeen, async (ctx, payload, session) => {
		const ids = payload.keys.flatMap((key) => DATED.get(key)?.id ?? []);
		if (!ctx.profile || ids.length === 0) {
			return { stored: false };
		}
		const list = await addSeenBadges(ctx.profile._id, ids, session);
		return { stored: list !== null };
	});
}
