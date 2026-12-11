// "Played" and "Returning players" tiles of the statistics overview: real
// counts from profiles' last play and the session log, null (hidden) while no
// play is recorded in the last year.
//   cd apps/server && bun test src/services/stats/statistics-players.test.ts
import { describe, expect, test } from "bun:test";
import { ServerDisconnectModel } from "@hype/db";

import { playerWindows } from "./statistics-players";
import { ago, makeProfile, seed, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("statistics players windows", () => {
	test("no play in the last year: played and returning are null, new still counts", async () => {
		await makeProfile({
			joinedAt: ago(2 * HOUR),
			lastPlayedAt: ago(400 * DAY),
		});
		await makeProfile({ joinedAt: ago(900 * DAY) });
		await seed(ServerDisconnectModel, [
			{ createdAt: ago(500 * DAY), sessionTime: 60, steamId: "1" },
		]);

		const { players } = await playerWindows();
		expect(players.played).toBeNull();
		expect(players.returning).toBeNull();
		expect(players.new).toEqual({ "1M": 1, "1w": 1, "1y": 1, "24h": 1 });
	});

	test("imported last play counts per window; returning joined before the window", async () => {
		// Joined years ago, played an hour ago: returning in every window.
		await makeProfile({ joinedAt: ago(900 * DAY), lastPlayedAt: ago(HOUR) });
		// Joined and played today: new, not returning, in every window.
		await makeProfile({ joinedAt: ago(3 * HOUR), lastPlayedAt: ago(2 * HOUR) });
		// Joined 10 days ago, played 2 days ago: returning in the week (joined
		// before it), new in the month and year (joined inside them).
		await makeProfile({ joinedAt: ago(10 * DAY), lastPlayedAt: ago(2 * DAY) });
		// Joined years ago, played 3 weeks ago: returning beyond the week.
		await makeProfile({
			joinedAt: ago(900 * DAY),
			lastPlayedAt: ago(21 * DAY),
		});
		// Played 2 years ago: outside every window.
		await makeProfile({
			joinedAt: ago(900 * DAY),
			lastPlayedAt: ago(730 * DAY),
		});

		const { players } = await playerWindows();
		expect(players.played).toEqual({ "1M": 4, "1w": 3, "1y": 4, "24h": 2 });
		expect(players.returning).toEqual({ "1M": 2, "1w": 2, "1y": 2, "24h": 1 });
	});

	test("a player in both the session log and the profile counts once", async () => {
		const p = await makeProfile({
			joinedAt: ago(900 * DAY),
			lastPlayedAt: ago(10 * DAY),
		});
		await seed(ServerDisconnectModel, [
			// A session whose end did not move the profile's last play.
			{ createdAt: ago(HOUR), sessionTime: 60, steamId: p.steamId },
			{ createdAt: ago(5 * DAY), sessionTime: 60, steamId: p.steamId },
			// Only in the session log (no profile row): not new, so returning.
			{ createdAt: ago(2 * HOUR), sessionTime: 60, steamId: "9" },
		]);

		const { players } = await playerWindows();
		expect(players.played).toEqual({ "1M": 2, "1w": 2, "1y": 2, "24h": 2 });
		expect(players.returning).toEqual({ "1M": 2, "1w": 2, "1y": 2, "24h": 2 });
	});
});
