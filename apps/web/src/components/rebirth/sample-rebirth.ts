// Layout samples for the rebirth page's loading screen and the dev badge
// board: one player before their first rebirth and one after four, with the
// real rules. Never shown as a real player's numbers.
import {
	REBIRTH_BADGES,
	type RebirthRecord,
	type RebirthStatus,
} from "@hype/contracts/rebirth";
import { rebirthPerks } from "@hype/contracts/rebirth-perks";

const AT = "2026-12-01T12:00:00.000Z";

const FIRST: RebirthRecord = {
	at: AT,
	boost: 3,
	chests: 4,
	from: 0,
	levelAfter: 245,
	levelBefore: 1200,
	spentXp: 19_100_000,
	to: 4,
};

const badges = (count: number) =>
	REBIRTH_BADGES.map((rebirths) => ({
		earnedAt: rebirths <= count ? AT : null,
		rebirths,
	}));

/** Level 1,200 and no rebirth yet: the XP pays for four. */
export const SAMPLE_REBIRTH_READY: RebirthStatus = {
	badges: badges(0),
	boost: 1,
	count: 0,
	history: [],
	level: 1200,
	lifetimeLevel: 1200,
	lifetimeXp: 23_525_000,
	next: { boost: 1.5, level: 150, number: 1, xp: 2_525_000 },
	perks: rebirthPerks(0),
	plan: {
		boost: 3,
		chests: 4,
		levelAfter: 245,
		spentXp: 19_100_000,
		to: 4,
	},
	xp: 23_525_000,
};

/** The same player after all four. */
export const SAMPLE_REBIRTH_DONE: RebirthStatus = {
	badges: badges(4),
	boost: 3,
	count: 4,
	history: [FIRST],
	level: 245,
	lifetimeLevel: 1200,
	lifetimeXp: 23_525_000,
	next: { boost: 3, level: 450, number: 5, xp: 8_525_000 },
	perks: rebirthPerks(4),
	plan: null,
	xp: 4_425_000,
};
