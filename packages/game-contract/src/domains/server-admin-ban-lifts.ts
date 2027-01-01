// Domain contract: server-admin, bans lifted on the website (#5086).
//
// When the website does not answer, a game server keeps a ban in SourceMod's
// own list. The website does not know that list, so a lift there left the
// player out of that one server. The `banlifts` section tells every official
// server which accounts had a ban lifted in the last 7 days and when;
// `titan-admin` takes its own ban away when it is older than the lift.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { UnixSeconds } from "../common";
import { defineServerSection } from "../registry";

/** Newest lifted bans sent in the `banlifts` section. */
export const BAN_LIFTS_SECTION_MAX = 200;
/** How long a lift is sent: longer than a server is away from the website. */
export const BAN_LIFTS_SECTION_DAYS = 7;

export const BanLiftsSection = z
	.object({
		/** SteamID64 → when its newest ban was lifted (unix seconds). Flat getter: `banlifts.accounts.<steamid64>`. */
		accounts: z.record(z.string(), UnixSeconds),
	})
	.strict();

export const banLiftsSection = defineServerSection({
	description:
		"Accounts with a ban that staff lifted in the last 7 days (at most 200, the newest first) and when, sent only to official servers and only for bans that count on the calling server. `titan-admin` takes away the ban that only this server has (`sm_addban`, or a ban made while the website did not answer) when it was made before the lift. An account can have another ban that still counts: the `bans` section decides who may play.",
	domain: "server-admin",
	name: "banlifts",
	schema: BanLiftsSection,
});
