// Every challenge of a season pack (services/challenges/season-pack.ts) can go
// up in game: its counter is a LAW code that a titan plugin sends. Smissmas
// 2026 shipped with `play_time`, which nothing sent, so nobody could finish
// "Home for the Holidays" and get the year of Titan+ (#726).
import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { SEASON_PACKS } from "../../apps/server/src/services/challenges/season-pack";
import { codes, SCRIPTING, sent, source } from "./sent-law-codes";

/** A direct write of the play time seconds (a reset on disconnect, #726). */
const SETS_PLAYED_SECONDS = /\bs_iPlayedSeconds(?:\[[^\]]*\]){1,2}\s*=/u;
const STEP_PER_USERID =
	/Playtime_Step\(GetClientUserId\(client\), s_iPlayedUserId\[client\]\[pot\], s_iPlayedSeconds\[client\]\[pot\]\)/u;
const NEW_USERID_RESETS =
	/if \(owner != userid\)\s*\{\s*owner = userid;\s*seconds = 0;/u;

test("every season challenge uses a counter a plugin sends", () => {
	expect(SEASON_PACKS.length).toBeGreaterThan(0);
	const dead = SEASON_PACKS.flatMap((pack) =>
		pack.challenges
			.filter((challenge) => !sent.has(challenge.module))
			.map(
				(challenge) => `${pack.name}: ${challenge.name} (${challenge.module})`
			)
	);
	expect(dead).toEqual([]);
});

test("the check itself sees a code nothing sends", () => {
	expect(sent.has("kill")).toBe(true);
	expect(sent.has("collect_item")).toBe(true);
	expect([...codes.values()]).toContain("spend_credits");
	expect(sent.has("spend_credits")).toBe(false);
});

test("the timer counters are sent: play time, distance on the ground and in the air", () => {
	// Weekly and class challenges count `distance` (#727); before titan-law sent
	// it, only a push_payload event field had that name.
	for (const code of ["play_time", "distance", "distance_air"]) {
		expect(sent.has(code)).toBe(true);
	}
});

test("a map change keeps the part minute of play time (#726)", () => {
	// SourceMod disconnects every client at a map change (same userid after),
	// so clearing the seconds there lost up to a minute per player per map.
	// Only Playtime_Step touches them, and it starts again for a new userid.
	const touching = readdirSync(join(SCRIPTING, "titan-law")).filter((file) =>
		SETS_PLAYED_SECONDS.test(source(`titan-law/${file}`))
	);
	expect(touching).toEqual([]);
	const playtime = source("titan-law/playtime.sp");
	expect(playtime).toMatch(STEP_PER_USERID);
	expect(source("titan-law/playtime_pure.sp")).toMatch(NEW_USERID_RESETS);
});
