// Domain contract: the "New" marks of the settings menu (#3001), part of the
// players-chat domain (ARCHITECTURE.md §15.2), for `!settings` and `!today`.
//
// `GET /players/:steamId64/new-settings` lists the settings that are new to one
// player, by the rule of the website (`@hype/contracts/new-marks`). When a
// section was opened, `player.settings.seen` puts its settings on the account's
// list of seen badges, so the marks are gone on the website too.
import { z } from "zod";

import { defineEvent } from "../registry";

/** Most settings in one event: more than a section of the menu has. */
export const SETTINGS_SEEN_MAX = 64;

/** `GET /players/:steamId64/new-settings`. */
export const NewSettingsResponse = z.object({
	/** Keys of the settings that are new to the player and not seen yet. */
	keys: z.array(z.string()),
});
export type NewSettingsResponse = z.infer<typeof NewSettingsResponse>;

export const playerSettingsSeen = defineEvent({
	class: "settings",
	description:
		'The player opened a section of the settings menu: the settings in it that were new to them. The server adds them to the account\'s list of seen badges, the one the website uses, so their "New" marks are gone in game and on the site. It only adds, so sending it again changes nothing. A key it does not know is left out (`stored` is false when none is left).',
	domain: "players-chat",
	emitters: ["titan-players"],
	limits: { perPlayerPerMinute: 30 },
	payload: z.object({
		keys: z
			.array(z.string().regex(/^[A-Za-z0-9]{1,31}$/))
			.min(1)
			.max(SETTINGS_SEEN_MAX),
	}),
	result: z.object({ stored: z.boolean() }),
	type: "player.settings.seen",
});
