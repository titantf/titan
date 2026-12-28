// The `!achievements` menu (titantf/titan#1954): the coins of the profile's
// Achievements tab, read from the same numbers.
//
// Run: bun test src/services/game/player-menus/achievements.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { ACHIEVEMENT_GROUPS, ACHIEVEMENTS } from "@hype/contracts/achievements";
import { CoinflipModel, ProfileModel } from "@hype/db";
import { PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([...PLAYERS_CHAT_MODELS, "Coinflip"]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
});

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/achievements?page=${encodeURIComponent(page)}`;

async function read(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const textsOf = ({ rows }: PlayerMenuScreen) => rows.map((row) => row.text);

const setStats = (stats: Record<string, number>) =>
	ProfileModel.updateOne(
		{ steamId: A },
		{
			$set: Object.fromEntries(
				Object.entries(stats).map(([key, value]) => [`stats.${key}`, value])
			),
		}
	);

describe("the first page", () => {
	test("the coins struck, then the ones closest to the next coin", async () => {
		await setStats({
			kills: 900,
			questsCompleted: 3,
			robotKills: 40,
			roundsWon: 8,
		});
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await CoinflipModel.collection.insertOne({
			ended: true,
			winnerId: profile?.userId,
		});

		const screen = await read();
		expect(screen).toMatchObject({
			site: `/u/${A}/achievements`,
			text: "2 of 64 coins struck.\n\nClosest to the next coin:",
			title: "Achievements",
		});
		expect(textsOf(screen)).toEqual([
			"Body Count: 900/1,000",
			"Last Team Standing: 8/10",
			"Contractor: 3/5",
			"Scrap Dealer: 40/100",
			"Struck: 2 of 16 achievements",
			"All achievements",
		]);
		expect(screen.rows.map((row) => row.id)).toEqual([
			"a:body-count",
			"a:last-team-standing",
			"a:contractor",
			"a:scrap-dealer",
			"struck",
			"all",
		]);
	});

	test("a new player has nothing struck to open", async () => {
		const screen = await read();
		expect(screen.text).toStartWith("0 of 64 coins struck.");
		expect(screen.rows.find((row) => row.id === "struck")).toMatchObject({
			off: true,
		});
		expect(await read("struck")).toMatchObject({
			rows: [],
			text: "No coins struck yet. The first goals are close.",
		});
	});

	test("opening it again shows what was done since", async () => {
		expect(textsOf(await read())).not.toContain("Body Count: 99/100");
		await setStats({ kills: 99 });
		expect(textsOf(await read())).toContain("Body Count: 99/100");
	});
});

describe("the pages below", () => {
	test("struck ones, the best metal first", async () => {
		await setStats({ kills: 100, robotKills: 50_000, roundsWon: 100 });
		await read();
		expect(textsOf(await read("struck"))).toEqual([
			"Scrap Dealer: Australium",
			"Last Team Standing: Silver",
			"Body Count: Bronze",
		]);
	});

	test("every achievement is in the page of its group", async () => {
		await setStats({ kills: 1000 });
		await read();
		const all = await read("all");
		expect(textsOf(all)).toEqual([
			"In the field: 2 of 28 coins",
			"Community: 0 of 20 coins",
			"Fortune: 0 of 16 coins",
		]);
		const groups = await Promise.all(all.rows.map((row) => read(row.id)));
		expect(groups.flatMap(({ rows }) => rows.map((row) => row.id))).toEqual(
			ACHIEVEMENTS.map(({ id }) => `a:${id}`)
		);
		expect(groups[0]?.title).toBe("Achievements -> In the field");
	});

	test("one achievement: the next goal and the coins", async () => {
		await setStats({ kills: 1240, robotKills: 60_000 });
		await read();
		const kills = await read("a:body-count");
		expect(kills).toMatchObject({
			text: "Get 10,000 kills for Gold.\n\nSo far: 1,240 of 10,000",
			title: "Achievements -> Body Count",
		});
		expect(textsOf(kills)).toEqual([
			"Bronze: 100 (struck)",
			"Silver: 1,000 (struck)",
			"Gold: 10K",
			"Australium: 100K",
		]);
		expect((await read("a:scrap-dealer")).text).toBe(
			"Every coin is struck.\n\nSo far: 60,000"
		);
	});

	test("the longest numbers are not cut", async () => {
		await setStats({
			kills: 99_999,
			questsCompleted: 499,
			robotAssists: 24_999,
			robotKills: 49_999,
			roundsWon: 4999,
		});
		const pages = [
			"",
			"struck",
			"all",
			...ACHIEVEMENT_GROUPS.map(({ id }) => `g:${id}`),
			...ACHIEVEMENTS.map(({ id }) => `a:${id}`),
		];
		const screens = await Promise.all(pages.map((page) => read(page)));
		for (const screen of screens) {
			for (const text of [screen.title, screen.text, ...textsOf(screen)]) {
				expect(text).not.toEndWith("..");
			}
		}
	});

	test("an unknown page is not there", async () => {
		const answers = await Promise.all(
			["nope", "g:nope", "a:nope", "a:"].map((page) =>
				getJson(sim, pathOf(page))
			)
		);
		expect(answers.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
	});
});

describe("who may read it", () => {
	test("the player reads their own, also with a private profile", async () => {
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "settings.privateProfile": true, "stats.kills": 100 } }
		);
		expect((await read()).text).toStartWith("1 of 64 coins struck.");
	});

	test("only for a player on the server", async () => {
		sim.connect(B);
		await sim.flush();
		const other = await createSimServer(app);
		expect((await getJson(other, pathOf("", B))).status).toBe(403);
		expect((await getJson(sim, pathOf("", B))).status).toBe(200);
	});

	test("there is nothing to do or to collect", async () => {
		const answer = await sim.request("POST", "/player-menu", {
			action: "a:body-count",
			key: crypto.randomUUID(),
			menu: "achievements",
			page: "",
			steamId: A,
		});
		expect(answer.status).toBe(404);
	});
});
