// players-chat reads: the `social` section (schema, determinism, unread
// notifications, rank), the read endpoints, the chat relay long-poll, MOTD
// links and the creator tag set by titan.tf (sponsorship approval or staff).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import {
	ChatMessageModel,
	DailyQuoteModel,
	EventModel,
	GamePlayerSocialModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	UpdateEntryModel,
} from "@hype/db";
import { SocialSection } from "@hype/game-contract";

import type { App } from "../../../app";
import { beginDrain, resetDrain } from "../../../lib/drain";
import { createSimServer } from "../testing/sim";
import { clearCreator, setCreator } from "./creator";
import { upcomingEvents } from "./reads";
import {
	A,
	addressOf,
	B,
	C,
	getJson,
	resetPlayersChat,
	sectionOf,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

async function threePlayers() {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	sim.connect(B, "Bravo");
	sim.connect(C, "Charlie");
	// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
	await sim.heartbeat();
	await sim.flush();
	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { country: "SG", score: 5000 } }
	);
	await ProfileModel.updateOne(
		{ steamId: B },
		{ $set: { country: "Singapore", score: 9000 } }
	);
	await ProfileModel.updateOne(
		{ steamId: C },
		{ $set: { country: "DE", score: 100 } }
	);
	return sim;
}

describe("social section", () => {
	test("parses with the contract schema and is deterministic (ETag/304)", async () => {
		const sim = await threePlayers();
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await NotificationModel.create([
			{ recipientId: profile?.userId, title: "a", type: "x" },
			{ recipientId: profile?.userId, title: "b", type: "x", viewed: true },
		]);
		const first = await sim.snapshot(A, { sections: ["social"] });
		expect(first.status).toBe(200);
		const social = SocialSection.parse(sectionOf(first, "social"));
		expect(social.unreadNotifications).toBe(1);
		expect(social.rank).toEqual({
			country: "Singapore",
			global: 2,
			globalTotal: 3,
			national: 2,
			nationalTotal: 2,
		});
		// The earned chat prefixes (#814): none of them yet.
		expect(social.prefixes.seasonRank).toEqual({ color: "", text: "" });
		expect(social.prefixes.guild.text).toBe("");
		expect(social.prefixes.title).toEqual({ color: "", text: "" });
		expect(social.weeklyRewards).toEqual({
			h10: false,
			h25: false,
			h50: false,
		});
		const second = await sim.snapshot(A, {
			etag: first.etag ?? "",
			sections: ["social"],
		});
		expect(second.status).toBe(304);
	});
});

describe("read endpoints", () => {
	test("rank, leaderboards and nations", async () => {
		const sim = await threePlayers();
		const rank = await getJson<{ global: number; national: number }>(
			sim,
			`/players/${C}/rank`
		);
		expect(rank.body).toMatchObject({ global: 3, national: 1 });

		const page = await getJson<{
			hasMore: boolean;
			items: { name: string; rank: number; steamId: string }[];
		}>(sim, "/leaderboards/players?size=2");
		expect(page.body.items.map((i) => i.steamId)).toEqual([B, A]);
		expect(page.body.hasMore).toBe(true);
		const next = await getJson<{ items: { rank: number }[] }>(
			sim,
			"/leaderboards/players?size=2&page=1"
		);
		expect(next.body.items[0]?.rank).toBe(3);
		const sg = await getJson<{ items: { steamId: string }[] }>(
			sim,
			"/leaderboards/players?country=SG"
		);
		expect(sg.body.items.map((i) => i.steamId)).toEqual([B, A]);

		const nations = await getJson<{
			items: { name: string; players: number; score: number }[];
		}>(sim, "/leaderboards/nations");
		expect(nations.body.items[0]).toMatchObject({ players: 2, score: 14_000 });
	});

	test("today feed, upcoming events, random names, online", async () => {
		const sim = await threePlayers();
		const now = Date.now();
		await EventModel.create([
			{
				endAt: new Date(now + 3_600_000),
				startAt: new Date(now - 60_000),
				title: "Live {red}one",
			},
			{
				endAt: new Date(now + 7_200_000),
				startAt: new Date(now + 3_600_000),
				title: "Soon",
			},
			{
				endAt: new Date(now + 7_200_000),
				startAt: new Date(now + 3_600_000),
				tags: ["Seasonal"],
				title: "Seasonal",
			},
			{
				endAt: new Date(now - 60_000),
				startAt: new Date(now - 7_200_000),
				title: "Over",
			},
		]);
		await UpdateEntryModel.create({
			date: new Date(now - 60_000),
			game: {
				endsAt: new Date(now + 3_600_000),
				startsAt: new Date(now - 60_000),
			},
			link: "https://example.com",
			slug: "patch-today",
			source: { id: "today", kind: "titan", url: "/updates/patch-today" },
			summary: "Patch",
			title: "Patch",
			type: "update",
		});
		await StoreItemModel.create([
			{ legacyId: 10, name: "Hat", price: 500, quality: "Rare" },
			{ function: "Item_Gift5", legacyId: 11, name: "Gift", price: 100 },
		]);
		const quote = { speaker: "Heavy", text: "I am bulletproof!" };
		await DailyQuoteModel.create(quote);
		const today = await getJson<{
			events: { active: { title: string }[]; upcoming: { title: string }[] };
			news: { count: number; latest: { title: string } };
			newestItems: { name: string }[];
			quote: { speaker: string; text: string } | null;
		}>(sim, `/players/${A}/today`);
		expect(today.status).toBe(200);
		expect(today.body.events.active.map((e) => e.title)).toEqual(["Live one"]);
		expect(today.body.events.upcoming.map((e) => e.title)).toEqual(["Soon"]);
		expect(today.body.news).toMatchObject({
			count: 1,
			latest: { title: "Patch" },
		});
		expect(today.body.newestItems.map((i) => i.name)).toEqual(["Hat"]);
		expect(today.body.quote).toEqual(quote);

		const upcoming = await getJson<{ items: unknown[] }>(
			sim,
			"/events/upcoming"
		);
		expect(upcoming.body.items).toHaveLength(2);

		const names = await getJson<{ items: string[] }>(
			sim,
			"/players/random-names?count=2"
		);
		expect(names.body.items).toHaveLength(2);

		const online = await getJson<{ players: number; servers: number }>(
			sim,
			"/stats/online"
		);
		expect(online.body).toEqual({ players: 3, servers: 1 });
	});

	test("upcoming events include recurring series, one occurrence each", async () => {
		// A fixed clock far from the real one keeps the per-minute cache apart.
		const now = new Date("2031-03-10T12:00:00Z");
		const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
		const week = 7 * 24;
		const [weekly] = await EventModel.create([
			{
				endAt: at(-2 * week + 1),
				repeatEnd: at(8 * week),
				repeatInterval: "week" as const,
				startAt: at(-2 * week - 1),
				title: "Weekly",
			},
		]);
		await EventModel.create(
			[-week, 0, week, 2 * week].map((h) => ({
				endAt: at(h + 1),
				parentId: weekly?._id,
				repeatEnd: at(8 * week),
				repeatInterval: "week" as const,
				startAt: at(h - 1),
				title: "Weekly",
			}))
		);
		const [daily] = await EventModel.create([
			{
				endAt: at(4),
				repeatEnd: at(10 * 24),
				repeatInterval: "day" as const,
				startAt: at(3),
				title: "Daily",
			},
		]);
		await EventModel.create(
			[1, 2, 3].map((d) => ({
				endAt: at(d * 24 + 4),
				parentId: daily?._id,
				repeatEnd: at(10 * 24),
				repeatInterval: "day" as const,
				startAt: at(d * 24 + 3),
				title: "Daily",
			}))
		);
		await EventModel.create({
			endAt: at(6),
			startAt: at(5),
			title: "One-off",
		});

		const items = await upcomingEvents(now);
		expect(items.map((e) => [e.title, e.live])).toEqual([
			["Weekly", true],
			["Daily", false],
			["One-off", false],
		]);
		expect(items[0]?.startAt).toBe(Math.floor(at(-1).getTime() / 1000));
		expect(items[1]?.id).toBe(String(daily?._id));
	});
});

describe("global chat relay", () => {
	test("relays other servers' global lines and web lines of this channel", async () => {
		const s1 = await createSimServer(app, { name: "Titan.TF | One" });
		const s2 = await createSimServer(app, { name: "Titan.TF | Two" });
		s1.connect(A, "Alpha");
		s2.connect(B, "Bravo");
		await Promise.all([s1.flush(), s2.flush()]);

		const start = await getJson<{
			items: unknown[];
			nextCursor: string | null;
		}>(s2, "/chat/messages");
		expect(start.body.items).toEqual([]);
		const cursor = start.body.nextCursor;

		s1.emit(
			"chat.message",
			A,
			{
				global: true,
				message: "hi {red}all",
				// The sender's chat line: colour codes stay, other control bytes go (#813).
				styled: "\u0007B8383BAlpha\u0007FFFFFF : \u0003hi\u0007zz all\n",
			},
			{ immediate: true }
		);
		s1.emit("chat.message", A, { global: false, message: "local only" });
		await s1.flush();
		await ChatMessageModel.create({
			channel: await addressOf(s2),
			message: "from the web",
			serverName: "Two",
			steamId: C,
			web: true,
		});

		const q = cursor ? `?after=${cursor}` : "";
		// The live hub hears each line from the change stream on its own, so
		// the two lines can come in two answers: listen until both are in.
		const relayed: {
			message: string;
			name: string;
			serverName: string;
			styled: string;
			web: boolean;
		}[] = [];
		let next = cursor;
		for (let i = 0; i < 5 && relayed.length < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each call continues from the last cursor
			const page = await getJson<{
				items: typeof relayed;
				nextCursor: string;
			}>(s2, `/chat/messages?after=${next}&wait=2`);
			relayed.push(...page.body.items);
			next = page.body.nextCursor;
		}
		const texts = relayed.map((i) => i.message);
		expect(texts).toEqual(["hi (red)all", "from the web"]);
		expect(relayed[0]).toMatchObject({
			name: "Alpha",
			styled: "\u0007B8383BAlpha\u0007FFFFFF : hizz all",
			web: false,
		});
		expect(relayed[1]?.serverName).toBe("Web");
		expect(relayed[1]?.styled).toBe("");

		// The sender's own server never gets its own lines back.
		const own = await getJson<{ items: unknown[] }>(s1, `/chat/messages${q}`);
		expect(own.body.items).toEqual([]);

		// Long-poll: wakes up when a line arrives.
		const waiting = getJson<{ items: { message: string }[] }>(
			s2,
			`/chat/messages?after=${next}&wait=5`
		);
		await sleep(300);
		s1.emit(
			"chat.message",
			A,
			{ global: true, message: "late" },
			{ immediate: true }
		);
		await s1.flush();
		const late = await waiting;
		expect(late.body.items.map((i) => i.message)).toEqual(["late"]);
	});

	test("a held listen call answers at once when the process shuts down", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Three" });
		sim.connect(A, "Alpha");
		await sim.flush();
		const start = await getJson<{ nextCursor: string }>(sim, "/chat/messages");
		const started = Date.now();
		const held = getJson<{ items: unknown[]; nextCursor: string }>(
			sim,
			`/chat/messages?after=${start.body.nextCursor}&wait=20`
		);
		await sleep(300);
		try {
			expect(beginDrain()).toBeGreaterThanOrEqual(1);
			const answer = await held;
			expect(answer.status).toBe(200);
			expect(answer.body.items).toEqual([]);
			expect(Date.now() - started).toBeLessThan(3000);
			// A call that still reaches this instance is not held either.
			const again = Date.now();
			await getJson(
				sim,
				`/chat/messages?after=${answer.body.nextCursor}&wait=20`
			);
			expect(Date.now() - again).toBeLessThan(2000);
		} finally {
			resetDrain();
		}
	});
});

describe("MOTD link", () => {
	test("official servers get a one-time link; community servers lack sso", async () => {
		const official = await createSimServer(app);
		official.connect(A);
		await official.flush();
		const link = await getJson<{ expiresAt: number; url: string }>(
			official,
			`/players/${A}/motd-link?redirect=/notifications`
		);
		expect(link.status).toBe(200);
		expect(link.body.url).toContain("/api/game/v1/public/motd/");
		const again = await getJson(official, `/players/${A}/motd-link`);
		expect(again.status).toBe(429);

		const community = await createSimServer(app, { trust: "community" });
		community.connect(B);
		await community.flush();
		const denied = await getJson(community, `/players/${B}/motd-link`);
		expect(denied.status).toBe(403);
	});
});

describe("creator tag", () => {
	const staff = {
		id: "64b000000000000000000001",
		name: "Staffer",
		steamId: "76561198000000999",
	};

	test("set and clear reach the snapshot, with source, setBy and a staff log row", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const creatorOf = async () =>
			sectionOf<{ creator: unknown }>(
				await sim.snapshot(A, { sections: ["social"] }),
				"social"
			).creator;
		expect(await creatorOf()).toEqual({ twitch: "", youtube: "" });

		const tag = await setCreator(
			A,
			{ youtube: "@TitanClips" },
			staff,
			"sponsorship"
		);
		expect(tag).toMatchObject({
			setBy: { id: staff.id },
			source: "sponsorship",
			twitch: "",
			youtube: "TitanClips",
		});
		expect(await creatorOf()).toEqual({ twitch: "", youtube: "TitanClips" });

		await setCreator(A, { twitch: "titan_live" }, staff, "admin");
		expect(await creatorOf()).toEqual({
			twitch: "titan_live",
			youtube: "TitanClips",
		});
		const cleared = await clearCreator(A, "twitch", staff);
		expect(cleared).toMatchObject({ source: "admin", twitch: "" });
		expect(await creatorOf()).toEqual({ twitch: "", youtube: "TitanClips" });

		const social = await GamePlayerSocialModel.findOne({ steamId: A }).lean();
		expect(String(social?.creator?.setBy)).toBe(staff.id);
		expect(social?.creator?.setAt).toBeInstanceOf(Date);
		const logs = await ServerLogModel.find({ actorId: staff.id })
			.sort({ _id: 1 })
			.lean();
		expect(logs.map((l) => l.message)).toEqual([
			`"Staffer <${staff.steamId}><>" set the creator tag of "${A}": YouTube @TitanClips (sponsorship)`,
			`"Staffer <${staff.steamId}><>" set the creator tag of "${A}": Twitch @titan_live (admin)`,
			`"Staffer <${staff.steamId}><>" cleared the Twitch creator tag of "${A}" (was @titan_live)`,
		]);
	});

	test("rejects handles outside the rule and an empty change", async () => {
		await expect(
			setCreator(A, { youtube: "{red}spam" }, staff, "admin")
		).rejects.toMatchObject({ code: "INVALID_CREATOR_HANDLE", status: 400 });
		await expect(
			setCreator(A, { twitch: "a".repeat(129) }, staff, "admin")
		).rejects.toMatchObject({ code: "INVALID_CREATOR_HANDLE" });
		await expect(setCreator(A, {}, staff, "admin")).rejects.toMatchObject({
			code: "INVALID_CREATOR_HANDLE",
		});
		expect(await GamePlayerSocialModel.exists({ steamId: A })).toBeNull();
		expect(await ServerLogModel.countDocuments({})).toBe(0);
	});

	test("tags from before keep showing (no source, no migration)", async () => {
		await GamePlayerSocialModel.collection.insertOne({
			creator: { twitch: "oldstreamer", youtube: "UColdchannel" },
			steamId: B,
		});
		const sim = await createSimServer(app);
		sim.connect(B);
		await sim.flush();
		const snap = await sim.snapshot(B, { sections: ["social"] });
		expect(sectionOf<{ creator: unknown }>(snap, "social").creator).toEqual({
			twitch: "oldstreamer",
			youtube: "UColdchannel",
		});
	});
});
