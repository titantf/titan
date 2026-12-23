// bun test apps/server/src/services/chat — runs against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	ActivityModel,
	ChatMessageModel,
	ChatQuotaLockModel,
	EmoteFavouriteModel,
	EmoteModel,
	LfgPartyModel,
	MarriageModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { clearCache } from "../stats/cache";
import { coupleOf, listCouples } from "./couples";
import { ObjectId } from "./db";
import {
	type ChatActor,
	createEmote,
	deleteEmote,
	favouriteEmote,
	listEmotes,
	resolveEmotes,
	unfavouriteEmote,
} from "./emotes";
import { ChatError } from "./errors";
import {
	badgeFor,
	cleanServerName,
	EMOTE_DELETE_WINDOW_MS,
	emoteLimitFor,
	extractEmoteNames,
	LFG_VISIBLE_MS,
	levelBucket,
	levelFromScore,
	MASTER_STEAM_ID,
} from "./format";
import { createParty, listParties } from "./lfg";
import { CHANNEL_MEMBERS_CACHE } from "./members";
import { listMessages, openChannel, postMessage } from "./messages";
import { registerChatServerDirectory } from "./servers";

const DB_URL = process.env.CHAT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

let seq = 0;
async function makeUser(
	opts: { plusUntil?: Date; role?: string; score?: number } = {}
): Promise<ChatActor> {
	seq += 1;
	const steamId = String(76_561_198_000_000_000n + BigInt(seq));
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: `user${seq}`,
		role: opts.role ?? "user",
		steamId,
	});
	await ProfileModel.create({
		name: `Player ${seq}`,
		plusUntil: opts.plusUntil,
		score: opts.score ?? 0,
		steamId,
		userId: user._id as ObjectId,
	});
	return {
		plusUntil: opts.plusUntil ?? null,
		role: opts.role ?? "user",
		steamId,
		userId: String(user._id),
	};
}

const codeOf = (error: unknown) =>
	error instanceof ChatError ? error.code : String(error);

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ChatMessageModel,
			ChatQuotaLockModel,
			EmoteModel,
			EmoteFavouriteModel,
			LfgPartyModel,
			MarriageModel,
			ProfileModel,
			UserModel,
			ActivityModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all([
		ChatMessageModel.deleteMany({}),
		EmoteModel.deleteMany({}),
		EmoteFavouriteModel.deleteMany({}),
		LfgPartyModel.deleteMany({}),
		MarriageModel.deleteMany({}),
	]);
});

describe("format helpers (legacy parity)", () => {
	test("CalculateLevel", () => {
		expect(levelFromScore(0)).toBe(1);
		expect(levelFromScore(999)).toBe(1);
		expect(levelFromScore(5500)).toBe(5);
		expect(levelFromScore(25_000)).toBe(25);
		expect(levelFromScore(45_000)).toBe(26);
		expect(levelFromScore(25_000 + 20_000 * 80)).toBe(105);
		expect(levelBucket(37)).toBe(30);
		expect(levelBucket(105)).toBe(100);
	});

	test("server name cleanup", () => {
		expect(cleanServerName("Titan.TF [EU] | Mann vs Machine")).toBe(
			"Mann vs Machine"
		);
		expect(cleanServerName("titan.tf [EU] | Mann vs Machine")).toBe(
			"Mann vs Machine"
		);
		expect(cleanServerName("◄ Cool Server ► ✦")).toBe("Cool Server");
		expect(cleanServerName("Foo | AOT")).toBe("Foo / AOT");
	});

	test("emote tokens", () => {
		expect(
			extractEmoteNames("hi :thonk: and :pog: :thonk: :bad name:")
		).toEqual(["thonk", "pog"]);
	});

	test("badges and emote limit", () => {
		const later = new Date(Date.now() + 60_000);
		expect(badgeFor({ role: "root", steamId: MASTER_STEAM_ID })).toBeNull();
		expect(badgeFor({ role: "root", steamId: "1" })).toBe("root");
		expect(badgeFor({ role: "mod", steamId: "1" })).toBe("mod");
		expect(badgeFor({ plusUntil: later, role: "user", steamId: "1" })).toBe(
			"plus"
		);
		expect(badgeFor({ role: "user", steamId: "1" })).toBeNull();
		expect(emoteLimitFor({ role: "user" })).toBe(5);
		expect(emoteLimitFor({ role: "mod" })).toBe(100);
		expect(emoteLimitFor({ plusUntil: later, role: "user" })).toBe(100);
	});
});

describe("emotes", () => {
	test("create enforces unique case-insensitive names", async () => {
		const a = await makeUser();
		await createEmote(a, {
			description: "",
			image: "https://x/a.png",
			name: "Thonk",
		});
		const err = await createEmote(a, {
			description: "",
			image: "https://x/b.png",
			name: "thonk",
		}).catch((e) => e);
		expect(codeOf(err)).toBe("EMOTE_EXISTS");
		const map = await resolveEmotes(["look :THONK: here"]);
		expect(map).toEqual({ thonk: "https://x/a.png" });
	});

	test("limit of 5 holds under 10 concurrent creates", async () => {
		const a = await makeUser();
		for (let i = 0; i < 4; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			await createEmote(a, {
				description: "",
				image: "https://x/a.png",
				name: `seed${i}`,
			});
		}
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, (_, i) =>
				createEmote(a, {
					description: "",
					image: "https://x/a.png",
					name: `race${i}`,
				})
			)
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok.length).toBe(1);
		for (const r of results) {
			if (r.status === "rejected") {
				expect(codeOf(r.reason)).toBe("EMOTE_LIMIT");
			}
		}
		expect(
			await EmoteModel.countDocuments({ creatorId: new ObjectId(a.userId) })
		).toBe(5);
	});

	test("delete: owner within 1h only; favourites cleaned up", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const { id } = await createEmote(owner, {
			description: "",
			image: "https://x/a.png",
			name: "gone",
		});
		await favouriteEmote(other, id);
		expect(codeOf(await deleteEmote(other, id).catch((e) => e))).toBe(
			"FORBIDDEN"
		);
		const late = new Date(Date.now() + EMOTE_DELETE_WINDOW_MS + 1000);
		expect(
			codeOf(await deleteEmote(owner, id, { now: late }).catch((e) => e))
		).toBe("DELETE_WINDOW_EXPIRED");
		await deleteEmote(owner, id);
		expect(await EmoteModel.exists({ _id: id })).toBeNull();
		expect(await EmoteFavouriteModel.countDocuments({ emoteId: id })).toBe(0);
	});

	test("favourites: once per user, unfavourite only own row, ordering", async () => {
		const owner = await makeUser();
		const fan1 = await makeUser();
		const fan2 = await makeUser();
		const a = await createEmote(owner, {
			description: "",
			image: "https://x/a.png",
			name: "aaa",
		});
		const b = await createEmote(owner, {
			description: "",
			image: "https://x/b.png",
			name: "bbb",
		});
		await favouriteEmote(fan1, b.id);
		await favouriteEmote(fan2, b.id);
		expect(codeOf(await favouriteEmote(fan1, b.id).catch((e) => e))).toBe(
			"ALREADY_FAVOURITED"
		);
		expect(codeOf(await unfavouriteEmote(fan1, a.id).catch((e) => e))).toBe(
			"NOT_FOUND"
		);
		const list = await listEmotes(fan1);
		expect(list.map((e) => e.name)).toEqual(["bbb", "aaa"]);
		expect(list[0]?.favourites).toBe(2);
		expect(list[0]?.isFavourite).toBe(true);
		await unfavouriteEmote(fan1, b.id);
		expect(await EmoteFavouriteModel.countDocuments({ emoteId: b.id })).toBe(1);
	});
});

describe("chat messages", () => {
	test("post, open, poll after, page before", async () => {
		const me = await makeUser({ score: 30_000 });
		await createEmote(me, {
			description: "",
			image: "https://x/p.png",
			name: "pog",
		});
		const first = await postMessage(me, "global", "hello :pog:");
		expect(first.item.serverName).toBe("Global");
		expect(first.item.web).toBe(true);
		expect(first.emotes).toEqual({ pog: "https://x/p.png" });
		expect(first.item.author.level).toBe(25);

		const opened = await openChannel("global", me);
		expect(opened.items.length).toBe(1);
		const second = await postMessage(me, "global", "<script>x</script>");
		// Stored as plain text; rendering escapes it.
		expect(second.item.message).toBe("<script>x</script>");

		const polled = await listMessages(
			"global",
			{ after: opened.cursor.after ?? undefined, eventsAfter: new Date() },
			me
		);
		expect(polled.items.map((m) => m.id)).toEqual([second.item.id]);
		const older = await listMessages("global", { before: second.item.id }, me);
		expect(older.items.map((m) => m.id)).toEqual([first.item.id]);
	});

	test("hasMore is exact (limit + 1 fetch): no extra empty page", async () => {
		const me = await makeUser();
		for (const text of ["one", "two", "three"]) {
			// biome-ignore lint/performance/noAwaitInLoops: ordered ids
			await postMessage(me, "global", text);
		}
		const exact = await listMessages("global", { limit: 3 }, me);
		expect(exact.items.map((m) => m.message)).toEqual(["one", "two", "three"]);
		expect(exact.hasMore).toBe(false);
		const page = await listMessages("global", { limit: 2 }, me);
		expect(page.items.map((m) => m.message)).toEqual(["two", "three"]);
		expect(page.hasMore).toBe(true);
		const rest = await listMessages(
			"global",
			{ before: page.cursor.before ?? undefined, limit: 2 },
			me
		);
		expect(rest.items.map((m) => m.message)).toEqual(["one"]);
		expect(rest.hasMore).toBe(false);
		const newer = await listMessages(
			"global",
			{ after: exact.items[0]?.id, limit: 1 },
			me
		);
		expect(newer.items.map((m) => m.message)).toEqual(["two"]);
		expect(newer.hasMore).toBe(true);
	});

	test("server channel uses directory name, global shows all", async () => {
		const me = await makeUser();
		registerChatServerDirectory({
			listServers: () =>
				Promise.resolve([
					{
						connecting: 0,
						countryId: "SG",
						flagId: "sg",
						hostname: "Titan.TF [SG] | Mann vs Machine",
						ip: "1.2.3.4:27015",
						map: "mvm_decoy",
						online: true,
						players: 3,
						regionId: "SEA",
						slots: 6,
					},
				]),
			playersIn: () => Promise.resolve([me.steamId]),
		});
		const posted = await postMessage(me, "1.2.3.4:27015", "hi");
		expect(posted.item.serverName).toBe("Mann vs Machine");
		expect(posted.item.map).toBe("mvm_decoy");
		expect(
			codeOf(await postMessage(me, "9.9.9.9:27015", "x").catch((e) => e))
		).toBe("CHANNEL_NOT_FOUND");
		const global = await openChannel("global", me);
		expect(global.items.length).toBe(1);
		const server = await openChannel("1.2.3.4:27015", me);
		expect(server.players.map((p) => p.steamId)).toEqual([me.steamId]);
	});

	test("Global members: everyone playing plus everyone online on the website", async () => {
		const [player, web, away, me] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const now = Date.now();
		await Promise.all([
			ProfileModel.updateOne(
				{ steamId: web.steamId },
				{ lastSeenWebAt: new Date(now - 60_000), status: "Web" }
			),
			ProfileModel.updateOne(
				{ steamId: away.steamId },
				{ lastSeenWebAt: new Date(now - 3_600_000), status: "Web" }
			),
		]);
		registerChatServerDirectory({
			listServers: () => Promise.resolve([]),
			playersIn: (ip) => Promise.resolve(ip === null ? [player.steamId] : []),
		});
		clearCache(CHANNEL_MEMBERS_CACHE);
		const ids = (list: { steamId: string }[]) =>
			list.map((p) => p.steamId).sort();
		const expected = [player.steamId, web.steamId].sort();
		const opened = await openChannel("global", me);
		expect(ids(opened.players)).toEqual(expected);
		// A poll carries the list too; a history page does not.
		const polled = await listMessages(
			"global",
			{ eventsAfter: new Date() },
			me
		);
		expect(ids(polled.players ?? [])).toEqual(expected);
		const older = await listMessages("global", { limit: 1 }, me);
		expect(older.players).toBeUndefined();
	});
});

describe("lfg", () => {
	test("create validates tags/players and expires after 6h", async () => {
		const me = await makeUser();
		const { id } = await createParty(me, {
			description: "",
			players: 99,
			tags: ["Payload", "Not A Tag", "Payload"],
			title: "Tryhard Tuesdays",
			voice: true,
		});
		const party = await LfgPartyModel.findById(id).lean();
		expect(party?.players).toBe(32);
		expect(party?.tags).toEqual(["Payload"]);
		expect(await ActivityModel.countDocuments({ refId: id })).toBe(1);
		const page = await listParties({ limit: 20 });
		expect(page.items.map((p) => p.id)).toEqual([id]);
		expect(page.nextCursor).toBeNull();
		expect(
			await listParties(
				{ limit: 20 },
				new Date(Date.now() + LFG_VISIBLE_MS + 1000)
			)
		).toEqual({ items: [], nextCursor: null });
	});

	test("list pages with a cursor, newest first", async () => {
		const me = await makeUser();
		const created = await Promise.all(
			[1, 2, 3].map((n) =>
				createParty(me, {
					description: "",
					players: 5,
					tags: [],
					title: `Party ${n}`,
					voice: false,
				})
			)
		);
		const ids = created.map((p) => p.id);
		await LfgPartyModel.updateMany({}, { $set: { createdAt: new Date() } });
		const first = await listParties({ limit: 2 });
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).not.toBeNull();
		const second = await listParties({
			cursor: first.nextCursor ?? undefined,
			limit: 2,
		});
		const seen = [...first.items, ...second.items].map((p) => p.id);
		expect(new Set(seen).size).toBe(seen.length);
		expect(seen.filter((id) => ids.includes(id)).sort()).toEqual(
			[...ids].sort()
		);
		expect(second.nextCursor).toBeNull();
	});
});

describe("couples", () => {
	test("ranked by score", async () => {
		const [a, b, c, d] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		if (!(a && b && c && d)) {
			throw new Error("setup");
		}
		await MarriageModel.create([
			{ score: 10, sourceSteamId: a.steamId, targetSteamId: b.steamId },
			{ score: 50, sourceSteamId: c.steamId, targetSteamId: d.steamId },
		]);
		const { items, total, pages } = await listCouples({
			limit: 100,
			page: 1,
			skip: 0,
		});
		expect(total).toBe(2);
		expect(pages).toBe(1);
		expect(items.map((i) => i.score)).toEqual([50, 10]);
		expect((await coupleOf(b.steamId))?.rank).toBe(2);
		expect(await coupleOf("76561197960265729")).toBeNull();
	});
});
