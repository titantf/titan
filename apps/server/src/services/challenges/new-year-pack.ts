// New Year 2027 (titantf/titan#1684): a free campaign for the turn of the year.
// It opens by itself at midnight on 31 December and closes at the end of
// 2 January, Singapore time; the website and the game show both in the player's
// own time. Five contracts can be done on any day of it, alone or in a team.
// The sixth asks to be on a server at one of the 27 hourly midnights (#1243,
// #1540): titan-law sends `newyear_show` once for everyone who is there, AFK or
// not, and ./newyear-show.ts takes it only in those hours.
//
// Rewards are paid the moment a contract or the pack is finished, so nothing is
// left to claim when it closes. The `challenges-ensure-season-pack` job makes
// it once; after that it is staff's, like any other campaign.
import { siteItemLegacyId } from "@hype/contracts/site-items";
import type { LawFilter } from "@hype/game-contract";

import { NEWYEAR_SHOW } from "./mode-modules";
import type { SeasonPack } from "./season-pack";

/** Store items of the set bonus (legacy ids). */
const XP_ITEM = 2302;
const GEMS_ITEM = 2303;
/** Confetti and party horns on every kill for the rest of the map. */
const PARTY_POPPER = 3994;
/** More XP for everyone on the server for half an hour. */
const PARTY_PACK = 3998;
/** Confetti on the player's profile page. */
const CONFETTI = siteItemLegacyId({ id: "effect-confetti", source: "flair" });

/**
 * Any enemy in any mode, player or robot. The mode rule is what keeps it so:
 * without one, a task that names robots counts in the robot modes only
 * (@hype/contracts/law-bots).
 */
const ANY_ENEMY: LawFilter = {
	gamemodes: { any: ["*"] },
	target: { sameTeam: false, self: false },
	v: 1,
};

export const NEW_YEAR_2027: SeasonPack = {
	category: "Winter Brawl",
	challenges: [
		{
			description: "Play for 60 minutes on any server, in any mode.",
			module: "play_time",
			name: "Party Guest",
			points: 60,
		},
		{
			description: "Eliminate 100 players or robots, in any mode.",
			filter: ANY_ENEMY,
			module: "kill",
			name: "Out with the Old",
			points: 100,
		},
		{
			description:
				"Team up: assist in eliminating 25 players or robots, in any mode.",
			filter: ANY_ENEMY,
			module: "assist",
			name: "Old Acquaintance",
			points: 25,
		},
		{
			description: "Play 3 rounds outside Mann vs. Machine, won or lost.",
			module: "play_round",
			name: "Fresh Start",
			points: 3,
		},
		{
			description: "Play 3 waves of Mann vs. Machine to the end, won or lost.",
			module: "play_wave",
			name: "New Year's Wave",
			points: 3,
		},
		{
			description:
				"Be on any server for one of the hourly fireworks shows on 31 December and 1 January. AFK counts too.",
			module: NEWYEAR_SHOW,
			name: "Midnight Somewhere",
			points: 1,
		},
	],
	description:
		"See in 2027 on any server: play, eliminate, assist and be there for one of the hourly fireworks shows. Finish all six for Confetti on your profile, 3 Party Poppers, a Party Pack, 20,000 XP and 1,000 Gems.",
	// The end of 2 January in Singapore.
	expiresAt: new Date("2027-01-02T16:00:00Z"),
	image: "/art/challenges/winter/new-year-2027.webp",
	key: "new-year-2027",
	name: "New Year 2027",
	plusMonths: 0,
	rewards: [
		...(CONFETTI === null ? [] : [{ itemLegacyId: CONFETTI, quantity: 1 }]),
		{ itemLegacyId: PARTY_POPPER, quantity: 3 },
		{ itemLegacyId: PARTY_PACK, quantity: 1 },
		{ itemLegacyId: XP_ITEM, quantity: 20_000 },
		{ itemLegacyId: GEMS_ITEM, quantity: 1000 },
	],
	// The start of 31 December in Singapore.
	unlockAt: new Date("2026-12-30T16:00:00Z"),
};
