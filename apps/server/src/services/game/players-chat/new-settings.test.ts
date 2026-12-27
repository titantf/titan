// The "New" marks of the settings menu in game (#3001): which settings are new
// to a player, and that an opened section goes on the seen list of the account,
// which the website uses too.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { playerSettingsFor } from "@hype/contracts/player-settings";
import { settingDates } from "@hype/contracts/setting-dates";
import { ProfileModel } from "@hype/db";
import {
	type NewSettingsResponse,
	playerSettingsSeen,
	SETTINGS_SEEN_MAX,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { addSeenBadges } from "../../core/seen-badges";
import { createSimServer, type SimServer } from "../testing/sim";
import { newSettingsOf } from "./new-settings";
import { A, B, resetPlayersChat, resultOf, setupPlayersChat } from "./testing";

/** A fixed day: the marks of these settings are gone 30 days after theirs. */
const NOW = Date.parse("2026-12-27T00:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const BUNNY_HOP_LIVE = Date.parse("2026-12-20");
const EVENT = "player.settings.seen";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

const newAt = (now = NOW) => newSettingsOf(A, now);

/** Player A on a server, with an account made at `joined` (`null`: from the old site). */
async function playing(joined: Date | null): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	// Not through mongoose: there the date can't be changed.
	await ProfileModel.collection.updateOne(
		{ steamId: A },
		joined ? { $set: { createdAt: joined } } : { $unset: { createdAt: "" } }
	);
	return sim;
}

const profile = async () => {
	const found = await ProfileModel.findOne({ steamId: A })
		.select({ seenBadges: 1 })
		.lean();
	if (!found) {
		throw new Error("no profile");
	}
	return found;
};

describe("the settings that are new to a player", () => {
	test("an account without a join date has all of them, and only what the menu has", async () => {
		await playing(null);
		const keys = await newAt();
		expect(keys).toEqual(
			expect.arrayContaining(["fov", "bunnyHop", "mvmTimer", "music"])
		);
		expect(keys).not.toContain("feedDrops");
		expect(keys).not.toContain("hideRoleIcons");
	});

	test("only what came after the player joined", async () => {
		await playing(new Date("2026-12-20T12:00:00Z"));
		const keys = await newAt();
		expect(keys).not.toContain("fov");
		expect(keys).not.toContain("bunnyHop");
		expect(keys).toContain("mvmTimer");
	});

	test("a new account has none", async () => {
		await playing(new Date(NOW));
		expect(await newAt()).toEqual([]);
	});

	test("for 30 days", async () => {
		await playing(null);
		const end = BUNNY_HOP_LIVE + 30 * DAY_MS;
		expect(await newAt(end - 1)).toContain("bunnyHop");
		expect(await newAt(end)).not.toContain("bunnyHop");
	});

	test("not what the player saw on the website", async () => {
		await playing(null);
		await addSeenBadges((await profile())._id, ["s-bunnyhop"]);
		const keys = await newAt();
		expect(keys).not.toContain("bunnyHop");
		expect(keys).toContain("fov");
	});

	test("nobody without a profile", async () => {
		expect(await newAt()).toEqual([]);
	});
});

describe("GET /players/:steamId64/new-settings", () => {
	test("answers the keys, never from a cache", async () => {
		const sim = await playing(null);
		const res = await sim.request("GET", `/players/${A}/new-settings`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("no-store");
		expect((await res.json()) as NewSettingsResponse).toEqual({
			keys: await newSettingsOf(A),
		});
	});

	test("only a game server, and only for a player who is on it", async () => {
		const sim = await playing(null);
		const path = "/players/nobody/new-settings";
		expect((await sim.request("GET", path)).status).toBe(400);
		const other = await sim.request("GET", `/players/${B}/new-settings`);
		expect(other.status).toBe(403);
		const open = await app.request(`/api/game/v1/players/${A}/new-settings`);
		expect(open.status).toBe(401);
	});
});

describe("player.settings.seen", () => {
	test("the settings of an opened section are not new any more", async () => {
		const sim = await playing(null);
		const keys = ["bunnyHop", "fov"];
		const row = sim.emit(EVENT, A, { keys });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			result: { stored: true },
			status: "applied",
		});
		expect((await profile()).seenBadges).toEqual(["s-bunnyhop", "s-fov"]);
		const left = await newAt();
		expect(left).not.toContain("bunnyHop");
		expect(left).not.toContain("fov");
		expect(left).toContain("mvmTimer");

		sim.emit(EVENT, A, { keys });
		await sim.flush({ duplicate: true });
		expect((await profile()).seenBadges).toEqual(["s-bunnyhop", "s-fov"]);
	});

	test("keeps what the website adds at the same time", async () => {
		const sim = await playing(null);
		const { _id } = await profile();
		await addSeenBadges(_id, ["arcade"]);
		sim.emit(EVENT, A, { keys: ["fov"] });
		await Promise.all([sim.flush(), addSeenBadges(_id, ["guilds"])]);
		await sim.flush();
		const seen = [...((await profile()).seenBadges ?? [])].sort();
		expect(seen).toEqual(["arcade", "guilds", "s-fov"]);
	});

	test("leaves out what is no setting of the menu", async () => {
		const sim = await playing(null);
		const row = sim.emit(EVENT, A, { keys: ["feedDrops", "noSuchSetting"] });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			result: { stored: false },
			status: "applied",
		});
		expect((await profile()).seenBadges ?? []).toEqual([]);
	});

	test("takes every section of the menu in one event", () => {
		const inGame = new Set<string>(
			playerSettingsFor("game").map(({ key }) => key)
		);
		const sections = Map.groupBy(
			settingDates().filter(({ key }) => inGame.has(key)),
			({ section }) => section
		);
		expect(sections.size).toBeGreaterThan(0);
		for (const dated of sections.values()) {
			const keys = dated.map(({ key }) => key);
			expect(keys.length).toBeLessThanOrEqual(SETTINGS_SEEN_MAX);
			expect(playerSettingsSeen.payload.safeParse({ keys }).success).toBe(true);
		}
	});
});
