// Test data of the rebirth window (#4587) for the Web shots workflow: a made-up
// player at level 1,200 without a rebirth, on /rebirth. The XP pays for four.
// The numbers are those of the page's own layout sample (sample-rebirth.ts).
// No rebirth is answered here, so a press on the last button is blocked.

import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/rebirth";
const CALLBACK = `\\"callbackURL\\":\\"${PAGE}\\"`;

const READY = {
	badges: [1, 2, 3, 4, 5, 10, 25, 50].map((rebirths) => ({
		earnedAt: null,
		rebirths,
	})),
	boost: 1,
	count: 0,
	history: [],
	level: 1200,
	lifetimeLevel: 1200,
	lifetimeXp: 23_525_000,
	next: { boost: 1.5, level: 150, number: 1, xp: 2_525_000 },
	perks: [],
	plan: { boost: 3, chests: 4, levelAfter: 245, spentXp: 19_100_000, to: 4 },
	xp: 23_525_000,
};
const PROPS = JSON.stringify(READY).replaceAll('"', '\\"');

const rebirthPage = async (html) =>
	(await signedInPage(PAGE, "RebirthView")(html)).replace(
		CALLBACK,
		`${CALLBACK},\\"initial\\":${PROPS}`
	);

export const rebirth = (viewer) => () => ({
	pages: [rebirthPage],
	reads: {
		"/api/core/viewer": () => ({ ...viewer, level: READY.level }),
		"/api/me/rebirth": () => READY,
	},
	writes: [],
});
