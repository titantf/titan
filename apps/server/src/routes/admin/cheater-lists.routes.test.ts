// Public lists of known cheaters on the staff pages (#2907): what counts as
// listed, who may see it, and that a list that is down never reads as "clean".
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
	CHEATER_LISTS,
	type ListedPlayersResponse,
	type PlayerCheaterListsResponse,
} from "@hype/contracts/cheater-lists";
import { BanModel, ProfileModel, UserModel } from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const {
	LISTS_FRESH_MS,
	LISTS_RETRY_MS,
	playerCheaterLists,
	readCheaterIds,
	setCheaterListFetch,
} = await import("../../services/admin/cheater-lists");

const DAY_MS = 86_400_000;
const [bots, milenko] = CHEATER_LISTS;
const STEAM64_BASE = 76_561_197_960_265_728n;
/** On both lists, so neither is ever empty; no player of ours. */
const STRANGER = "76561198999999999";

const steam3 = (steamId: string) => `[U:1:${BigInt(steamId) - STEAM64_BASE}]`;
const entry = (steamId: string, ...attributes: string[]) => ({
	attributes,
	steamid: steam3(steamId),
});
type Entry = ReturnType<typeof entry>;

/** The lists as GitHub would send them; null: that one is down. */
let answers: Record<string, Entry[] | null> = {};
let asked = 0;
const github = ((url: string) => {
	asked += 1;
	const players = answers[url];
	return Promise.resolve(
		players
			? Response.json({ players: [entry(STRANGER, "cheater"), ...players] })
			: new Response("down", { status: 503 })
	);
}) as unknown as typeof fetch;

function lists(first: Entry[] | null, second: Entry[] | null) {
	answers = { [bots?.fileUrl ?? ""]: first, [milenko?.fileUrl ?? ""]: second };
	asked = 0;
	setCheaterListFetch(github);
}

beforeEach(() => lists([], []));
afterAll(() => setCheaterListFetch(fetch));

const json = async <T>(res: Response) => (await res.json()) as T;
const all = async (user: SessionUser = staff.mod) =>
	json<ListedPlayersResponse>(
		await call("GET", "/api/admin/cheater-lists", { user })
	);
const about = async (target: SessionUser) =>
	(
		await json<PlayerCheaterListsResponse>(
			await call("GET", `/api/admin/users/${target.id}/cheater-lists`, {
				user: staff.mod,
			})
		)
	).lists.map((list) => list.listed);

const playedDaysAgo = (user: SessionUser, days: number) =>
	ProfileModel.updateOne(
		{ steamId: user.steamId },
		{ $set: { lastPlayedAt: new Date(Date.now() - days * DAY_MS) } }
	);

test("only cheating counts, and broken rows are left out", () => {
	const ids = readCheaterIds({
		players: [
			entry("76561198000000001", "cheater"),
			entry("76561198000000002", "racist", "exploiter"),
			entry("76561198000000003", "racist"),
			{ attributes: "cheater", steamid: steam3("76561198000000004") },
			{ attributes: ["cheater"], steamid: "someone" },
			null,
		],
	});
	expect([...(ids ?? [])]).toEqual(["76561198000000001", "76561198000000002"]);
	for (const body of [undefined, null, {}, { players: [] }, "x"]) {
		expect(readCheaterIds(body)).toBeNull();
	}
});

test("only staff see the lists", async () => {
	const player = await makeUser("user");
	const paths = [
		"/api/admin/cheater-lists",
		`/api/admin/users/${player.id}/cheater-lists`,
	];
	const refused = await Promise.all(
		paths.map((path) => call("GET", path, { user: player }))
	);
	expect(refused.map((res) => res.status)).toEqual([403, 403]);
	expect(asked).toBe(0);
});

describe("players on a list", () => {
	test("who played last comes first, with counts, and nobody gets banned", async () => {
		const [fresh, old, clean] = [
			await makeUser("user"),
			await makeUser("user"),
			await makeUser("user"),
		];
		await playedDaysAgo(fresh, 1);
		await playedDaysAgo(old, 90);
		await playedDaysAgo(clean, 2);
		await UserModel.updateOne({ _id: old.id }, { $set: { banned: true } });
		lists(
			[entry(old.steamId, "cheater"), entry(fresh.steamId, "cheater")],
			[entry(fresh.steamId, "cheater")]
		);
		const { counts, items, lists: read } = await all();
		expect(items.map((p) => [p.id, p.banned, p.lists])).toEqual([
			[fresh.id, false, ["tf2-bot-detector", "milenko"]],
			[old.id, true, ["tf2-bot-detector"]],
		]);
		expect(counts).toEqual({
			listed: 2,
			listedBanned: 1,
			listedLately: 1,
			listedLatelyNotBanned: 1,
			listedLatelyOnAll: 1,
			playersLately: 2,
		});
		expect(read).toEqual([
			{ entries: 3, id: "tf2-bot-detector" },
			{ entries: 2, id: "milenko" },
		]);
		expect(await about(fresh)).toEqual([true, true]);
		expect(await about(old)).toEqual([true, false]);
		expect(await about(clean)).toEqual([false, false]);
		expect(await BanModel.countDocuments({ steamId: fresh.steamId })).toBe(0);
	});

	test("a ban that ran out is no ban", async () => {
		const player = await makeUser("user");
		await UserModel.updateOne(
			{ _id: player.id },
			{ $set: { banExpires: new Date(Date.now() - DAY_MS), banned: true } }
		);
		lists([entry(player.steamId, "cheater")], []);
		expect((await all()).items.map((p) => p.banned)).toEqual([false]);
	});
});

describe("a list that can't be read", () => {
	test("is unknown, not clean, and the other one still works", async () => {
		const player = await makeUser("user");
		lists(null, [entry(player.steamId, "cheater")]);
		expect(await about(player)).toEqual([null, true]);
		expect((await all()).lists[0]?.entries).toBeNull();
	});

	test("is asked for again after a while, and keeps its last copy", async () => {
		const id = "76561198000000009";
		const listed = async (now: number) =>
			(await playerCheaterLists(id, now)).lists.map((list) => list.listed);
		lists([entry(id, "cheater")], []);
		const start = Date.now();
		expect(await listed(start)).toEqual([true, false]);
		expect(await listed(start + LISTS_FRESH_MS - 1)).toEqual([true, false]);
		expect(asked).toBe(2);
		answers = {};
		const later = start + LISTS_FRESH_MS;
		expect(await listed(later)).toEqual([true, false]);
		expect(await listed(later + LISTS_RETRY_MS - 1)).toEqual([true, false]);
		expect(asked).toBe(4);
		await listed(later + LISTS_RETRY_MS);
		expect(asked).toBe(6);
	});
});
