// Social profiles: author badges, the guestbook, mirrored activity and the
// profile analysis.
import { describe, expect, test } from "bun:test";
import {
	ActivityModel,
	mongoose,
	PostModel,
	ProfileModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
	UserModel,
} from "@hype/db";
import { toSteam2 } from "@hype/db/lib/steamid";

import { registerChatServerDirectory } from "../chat/servers";
import { calculateLevel } from "../core/level";
import { mapActivity, syncActivityPosts } from "./activity-bridge";
import { badgeFor } from "./authors";
import { searchProfiles } from "./directory";
import { bucketOf, listSessions, profileAnalysis } from "./profile-analysis";
import { resolveProfile } from "./profiles";
import { makeUser, registerSocialSuite } from "./social.fixtures";
import { describeSystemPost } from "./system-posts";
import { addWallComment, deleteWallComment, listWallComments } from "./wall";

registerSocialSuite();

describe("authors", () => {
	test("badge uses the highest of a multi-role string", () => {
		expect(badgeFor("admin,mod", false)?.kind).toBe("admin");
		expect(badgeFor("user", true)?.kind).toBe("plus");
		expect(badgeFor(undefined, false)).toBeNull();
		expect(calculateLevel(Number.NaN)).toBe(1);
	});

	test("resolveProfile accepts the user id fallback", async () => {
		const u = await makeUser("resolver");
		expect((await resolveProfile(u.id))?.steamId).toBe(u.steamId);
		expect((await resolveProfile(u.steamId))?.steamId).toBe(u.steamId);
	});
});

describe("player directory", () => {
	const seen = (minutesAgo: number) => ({
		country: "DE",
		lastSeenWebAt: new Date(Date.now() - minutesAgo * 60_000),
	});
	const hidden = { settings: { privateProfile: true } };

	test("a private profile shows no country or presence, and stands last", async () => {
		// Last seen: dirp-b, dirp-a, dirp-d, dirp-c, dirp-e. Private: a and b.
		await makeUser("dirp-a", { ...seen(2), ...hidden });
		await makeUser("dirp-b", { ...seen(1), ...hidden });
		await makeUser("dirp-c", seen(60));
		await makeUser("dirp-d", seen(3));
		await makeUser("dirp-e");
		const names = async (page: number, limit: number) =>
			(await searchProfiles("dirp-", page, limit)).items.map((p) => p.name);

		const { items, total } = await searchProfiles("dirp-", 1, 10);
		expect(total).toBe(5);
		const row = (name: string) => items.find((p) => p.name === name);
		for (const name of ["dirp-a", "dirp-b"]) {
			expect(row(name)).toMatchObject({
				country: "",
				countryCode: null,
				online: false,
			});
		}
		expect(row("dirp-d")).toMatchObject({
			country: "Germany",
			countryCode: "DE",
			online: true,
		});
		expect(row("dirp-c")).toMatchObject({ countryCode: "DE", online: false });

		// The private ones by account, newest first, not by their last visit.
		const order = ["dirp-d", "dirp-c", "dirp-e", "dirp-b", "dirp-a"];
		expect(items.map((p) => p.name)).toEqual(order);
		await ProfileModel.collection.updateOne(
			{ name: "dirp-a" },
			{ $set: { lastSeenWebAt: new Date() } }
		);
		expect(await names(1, 10)).toEqual(order);

		// Every page size gives the same list: no gap and no repeat.
		for (const limit of [1, 2, 3, 4]) {
			const pages = Array.from({ length: 5 }, (_, i) => names(i + 1, limit));
			// biome-ignore lint/performance/noAwaitInLoops: one page size at a time
			expect((await Promise.all(pages)).flat()).toEqual(order);
		}
	});

	test("finds accents, colour codes, a username and a SteamID", async () => {
		const accent = await makeUser("Dïrq Plaza", seen(1));
		const coloured = await makeUser("<#ef8141>Dirq Red", seen(2));
		const plain = await makeUser("dirq", seen(3));
		const handle = await makeUser("Someone", {
			...seen(4),
			username: "dirqhandle",
		});
		const ids = async (q: string, page = 1, limit = 10) =>
			(await searchProfiles(q, page, limit)).items.map((p) => p.id);
		const everyone = [accent.id, coloured.id, plain.id, handle.id];
		expect(await ids("dirq")).toEqual(everyone);
		expect((await searchProfiles("dirq", 1, 10)).total).toBe(4);
		// The next page goes on where the first one ends.
		expect(await ids("dirq", 2, 3)).toEqual([handle.id]);
		expect(await ids(handle.steamId)).toEqual([handle.id]);
		expect(await ids(toSteam2(handle.steamId))).toEqual([handle.id]);
	});

	test("undercover staff carry no staff badge in it", async () => {
		const staff = await makeUser("diru-staff", {
			settings: { undercover: true },
		});
		await UserModel.updateOne({ _id: staff.id }, { $set: { role: "admin" } });
		const { items } = await searchProfiles("diru-", 1, 10);
		expect(items.map((p) => p.badge)).toEqual([null]);
	});
});

describe("guestbook", () => {
	test("write, list (cursor) and delete permissions", async () => {
		const owner = await makeUser("wall-owner");
		const guest = await makeUser("wall-guest");
		const stranger = await makeUser("wall-stranger");
		const { post: first } = await addWallComment(guest, owner.steamId, "hi");
		await addWallComment(guest, owner.steamId, "second");
		const page = await listWallComments(owner.steamId, null, undefined, 1);
		expect(page.items.length).toBe(1);
		expect(page.nextCursor).not.toBeNull();
		const rest = await listWallComments(
			owner.steamId,
			null,
			page.nextCursor ?? undefined,
			10
		);
		expect(rest.items.length).toBe(1);
		await expect(deleteWallComment(stranger, first.id)).rejects.toMatchObject({
			status: 403,
		});
		await deleteWallComment(owner, first.id);
		await expect(deleteWallComment(owner, first.id)).rejects.toMatchObject({
			status: 404,
		});
		await expect(
			addWallComment(guest, owner.steamId, "   ")
		).rejects.toMatchObject({ code: "EMPTY" });
	});
});

describe("activity bridge", () => {
	test("maps casino / lfg / plus activities to system posts", () => {
		const base = { _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
		const safe = mapActivity(
			{
				...base,
				actorId: new mongoose.Types.ObjectId(),
				payload: { number: 3, pot: 12_500 },
				type: "casino.safe.unlocked",
			},
			{ name: "Winner", steamId: "76561198000000001" }
		);
		expect(safe?.kind).toBe("safe_unlocked");
		const title = describeSystemPost(safe?.kind ?? "user", safe?.payload, {
			postId: "abcd",
		})?.title;
		expect(title).toBe("The 3rd safe was unlocked by Winner");
		const plus = mapActivity(
			{
				...base,
				payload: { amountCents: 500, currency: "usd", months: 1 },
				type: "plus.purchase",
			},
			null
		);
		expect(
			describeSystemPost("plus_donation", plus?.payload, {
				actorName: "Alice",
				postId: "a",
			})?.title
		).toBe("Alice has donated USD 5.00");
		expect(mapActivity({ ...base, type: "coinflip.won" }, null)).toBeNull();
	});

	test("mirrors each public activity exactly once, even when runs overlap", async () => {
		const actor = await makeUser("bridge-actor");
		await ActivityModel.create([
			{
				actorId: actor.id,
				payload: { description: "", players: 4, title: "Mvm" },
				refId: "p1",
				type: "lfg.party",
			},
			{ payload: { number: 9 }, type: "casino.safe.spawned" },
			{
				actorId: actor.id,
				payload: { number: 2, pot: 900, ticket: 5 },
				type: "casino.lottery.drawn",
			},
			{
				payload: { log: "x" },
				type: "admin.titanium.grant",
				visibility: "private",
			},
			{ payload: {}, type: "coinflip.won" },
		]);
		const runs = await Promise.all([
			syncActivityPosts(),
			syncActivityPosts(),
			syncActivityPosts(),
		]);
		expect(runs.reduce((n, r) => n + r.created, 0)).toBe(3);
		expect(await PostModel.countDocuments({ refType: "Activity" })).toBe(3);
		expect((await syncActivityPosts()).created).toBe(0);
		const lfg = await PostModel.findOne({ kind: "lfg" }).lean();
		expect(String(lfg?.authorId)).toBe(actor.id);
		const lottery = await PostModel.findOne({ kind: "lottery_winner" }).lean();
		expect(lottery?.authorId).toBeUndefined();
		expect(
			describeSystemPost("lottery_winner", lottery?.payload, { postId: "a" })
				?.title
		).toBe("bridge-actor has won $9 from Lottery #2");
	});
});

describe("profile analysis", () => {
	test("buckets connects and playtime; sessions are cursor-paged", async () => {
		const steamId = "76561198000004242";
		const now = new Date("2026-10-21T12:30:00Z"); // Wednesday
		await ServerConnectModel.create([
			{
				createdAt: new Date("2026-10-21T10:05:00Z"),
				ip: "1.1.1.1:27015",
				server: "A",
				steamId,
			},
			{
				createdAt: new Date("2026-10-21T10:45:00Z"),
				ip: "1.1.1.1:27015",
				server: "A",
				steamId,
			},
			{
				createdAt: new Date("2026-10-19T08:00:00Z"),
				ip: "2.2.2.2:27015",
				server: "B",
				steamId,
			},
		]);
		await ServerDisconnectModel.create([
			{
				createdAt: new Date("2026-10-21T11:00:00Z"),
				ip: "1.1.1.1:27015",
				sessionTime: 3600,
				steamId,
			},
			{
				createdAt: new Date("2026-10-19T09:00:00Z"),
				ip: "2.2.2.2:27015",
				sessionTime: 600,
				steamId,
			},
		]);
		await ServerPlaytimeModel.create({
			blu: 10,
			red: 20,
			spectator: 5,
			steamId,
			total: 35,
		});
		const day = await profileAnalysis(steamId, "day", now);
		expect(day.buckets.length).toBe(24);
		expect(day.buckets.find((b) => b.label === "10:00")?.sessions).toBe(2);
		expect(day.buckets.find((b) => b.label === "11:00")?.seconds).toBe(3600);
		const all = await profileAnalysis(steamId, "all", now);
		expect(all.buckets.map((b) => b.label)[0]).toBe("Monday");
		expect(all.buckets.find((b) => b.label === "Monday")?.sessions).toBe(1);
		expect(all.buckets.find((b) => b.label === "Wednesday")?.sessions).toBe(2);
		expect(all.servers[0]).toMatchObject({
			ip: "1.1.1.1:27015",
			seconds: 3600,
			sessions: 2,
		});
		expect(all.playtime?.total).toBe(35);
		const week = await profileAnalysis(steamId, "week", now);
		expect(week.buckets.at(-1)?.label).toBe("2026-10-21");
		expect(bucketOf("all", new Date("2026-10-25T00:00:00Z"))).toBe("Sunday");
		const first = await listSessions(steamId, undefined, 1);
		expect(first.items[0]?.seconds).toBe(3600);
		const next = await listSessions(steamId, first.nextCursor ?? undefined, 5);
		expect(next.items.map((i) => i.seconds)).toEqual([600]);
		expect(next.nextCursor).toBeNull();
	});

	test("a server that stored only its address shows its name (#2162)", async () => {
		const steamId = "76561198000004343";
		const rows = [
			{ ip: "idle.example:27015", server: "idle.example:27015" },
			{ ip: "new.example:27015", server: "new.example:27015" },
			{ ip: "1.1.1.1:27015", server: "titan.tf HK | x1000" },
		].map((row, i) => ({
			...row,
			createdAt: new Date(Date.UTC(2026, 9, 21, 10 - i)),
			steamId,
		}));
		await ServerConnectModel.create(rows);
		await ServerDisconnectModel.create(rows);
		const known = { alias: "", place: "HK" };
		registerChatServerDirectory({
			listServers: () => Promise.resolve([]),
			playersIn: () => Promise.resolve([]),
			serverNames: () =>
				Promise.resolve([
					{
						...known,
						hostname: "titan.tf HK | Idle",
						ip: "idle.example:27015",
					},
					{ ...known, hostname: "", ip: "new.example:27015" },
				]),
		});
		const names = ["[HK] Idle", "[HK] Server", "[HK] x1000"];
		const { items } = await listSessions(steamId, undefined, 5);
		expect(items.map((i) => i.server)).toEqual(names);
		const { servers } = await profileAnalysis(steamId, "all");
		expect(servers.map((s) => s.server).sort()).toEqual(names);
	});
});
