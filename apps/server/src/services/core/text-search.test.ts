// Public search stays inside index ranges: player autocomplete is a
// case-insensitive prefix over {name} / {username}, forum and activity search
// use phrase $text, and the number of concurrent searches is capped.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { ForumThreadModel, mongoose, PostModel, ProfileModel } from "@hype/db";

import { commonPrefixMatches, globalSearch, searchUsers } from "./search";
import "./search-providers";
import { testDatabaseUrl } from "../../testing/db";
import { profileReads } from "../../testing/profiler";
import {
	caseInsensitivePrefix,
	orWhenSlow,
	SearchBusy,
	searchesRunning,
	withSearchSlot,
} from "./text-search";

const DB_URL =
	process.env.CORE_SEARCH_TEST_DATABASE_URL ?? testDatabaseUrl("core_search");

const FILLER = 4000;

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: true });
	await Promise.all(
		[ProfileModel, ForumThreadModel, PostModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
	const base = 76_561_198_100_000_000n;
	await ProfileModel.insertMany(
		Array.from({ length: FILLER }, (_, i) => ({
			name: `filler ${i}`,
			score: i,
			steamId: String(base + BigInt(i)),
			userId: new mongoose.Types.ObjectId(),
			...(i % 2 === 0 ? { username: `handle_${i}` } : {}),
		}))
	);
	await ProfileModel.insertMany([
		{
			name: "Zebra One",
			score: 5,
			steamId: String(base + 9001n),
			userId: new mongoose.Types.ObjectId(),
		},
		{
			name: "zEBRA two",
			score: 50,
			steamId: String(base + 9002n),
			userId: new mongoose.Types.ObjectId(),
		},
		{
			name: "Not a zebra",
			score: 99,
			steamId: String(base + 9003n),
			userId: new mongoose.Types.ObjectId(),
		},
		{
			name: "Someone",
			score: 1,
			steamId: String(base + 9004n),
			userId: new mongoose.Types.ObjectId(),
			username: "ZebraFan",
		},
	]);
	const authorId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		name: "<#ef8141>Quill Man",
		score: 1,
		steamId: String(base + 9005n),
		userId: authorId,
	});
	await ForumThreadModel.insertMany(
		Array.from({ length: 300 }, (_, i) => ({
			authorId,
			message:
				i === 7 ? "Where is the Sandvich Shop? asking" : `filler body ${i}`,
			steamId: "76561198000000001",
			title: i === 3 ? "The sandvich shop is open" : `thread ${i}`,
			viewCount: i,
		}))
	);
	await PostModel.insertMany(
		Array.from({ length: 300 }, (_, i) => ({
			authorId,
			message: i === 5 ? "selling a SANDVICH SHOP key" : `post ${i}`,
		}))
	);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/** The queries `fn` runs, with its result. */
const profiled = <T>(fn: () => Promise<T>) => profileReads(fn, { op: "query" });

describe("caseInsensitivePrefix", () => {
	test("expands the first letters into tight ranges", () => {
		const q = caseInsensitivePrefix("name", "ab") as {
			$or: { name: { $gte: string; $lt: string } }[];
		};
		expect(q.$or.map((b) => [b.name.$gte, b.name.$lt]).sort()).toEqual([
			["AB", "AC"],
			["Ab", "Ac"],
			["aB", "aC"],
			["ab", "ac"],
		]);
		// Non-letters have one variant; regex metacharacters stay literal.
		const dots = caseInsensitivePrefix("name", "1.*") as {
			$or: { name: { $regex: string } }[];
		};
		expect(dots.$or).toHaveLength(1);
		expect(dots.$or[0]?.name.$regex).toBe("^1\\.\\*");
	});
});

describe("searchUsers", () => {
	test("matches name / username prefixes case-insensitively, by score", async () => {
		const hits = await searchUsers("zebra", 10);
		expect(hits.map((h) => h.name)).toEqual([
			"zEBRA two",
			"Zebra One",
			"Someone",
		]);
	});

	test("finds names with spaces, accents and other alphabets (#770)", async () => {
		const base = 76_561_198_100_090_000n;
		await ProfileModel.insertMany([
			{
				name: "José Plaza",
				score: 3,
				steamId: String(base + 1n),
				userId: new mongoose.Types.ObjectId(),
			},
			{
				name: "Ёжик в тумане",
				score: 3,
				steamId: String(base + 2n),
				userId: new mongoose.Types.ObjectId(),
			},
		]);
		const names = async (q: string) =>
			(await searchUsers(q, 5)).map((h) => h.name);
		expect(await names("jose p")).toEqual(["José Plaza"]);
		expect(await names("JOSÉ")).toEqual(["José Plaza"]);
		expect(await names("ёжик в")).toEqual(["Ёжик в тумане"]);
	});

	test("reads only matching index keys, never the whole collection", async () => {
		const { ops } = await profiled(() => searchUsers("zeb", 5));
		const reads = ops.filter((op) => String(op.ns).endsWith(".profiles"));
		expect(reads.length).toBeGreaterThan(0);
		for (const op of reads) {
			expect(op.planSummary).not.toContain("COLLSCAN");
			expect(op.docsExamined ?? 0).toBeLessThan(20);
			expect(op.keysExamined ?? 0).toBeLessThan(50);
		}
	});
});

describe("a start that very many names share (#1056)", () => {
	test("reads from the highest score down, and keeps the exact name", async () => {
		const names = (await commonPrefixMatches("filler", 3)).map((p) => p.name);
		expect(names).toEqual([
			`filler ${FILLER - 1}`,
			`filler ${FILLER - 2}`,
			`filler ${FILLER - 3}`,
		]);
		const exact = await commonPrefixMatches("zebra ONE", 3);
		expect(exact[0]?.name).toBe("Zebra One");
	});

	test("only a query past its time limit uses the fallback", async () => {
		const slow = () =>
			Promise.reject(Object.assign(new Error("too slow"), { code: 50 }));
		expect(await orWhenSlow<string>(slow, () => "other")).toBe("other");
		const broken = () => Promise.reject(new Error("down"));
		await expect(orWhenSlow<string>(broken, () => "other")).rejects.toThrow(
			"down"
		);
	});
});

describe("globalSearch", () => {
	test("forum and activity use the phrase text index", async () => {
		const { ops, result } = await profiled(() => globalSearch("sandvich shop"));
		const forum = result.find((s) => s.key === "forum");
		expect(forum?.items.map((i) => i.title).sort()).toEqual([
			"The sandvich shop is open",
			"thread 7",
		]);
		const activity = result.find((s) => s.key === "activity");
		expect(activity?.items).toHaveLength(1);
		// The author's name goes without its colour codes.
		for (const item of [...(forum?.items ?? []), ...(activity?.items ?? [])]) {
			expect(item.description).toBe("Quill Man");
		}
		for (const op of ops) {
			const ns = String(op.ns);
			if (ns.endsWith(".forum_threads") || ns.endsWith(".social_posts")) {
				expect(op.planSummary).not.toContain("COLLSCAN");
				expect(op.docsExamined ?? 0).toBeLessThan(10);
			}
		}
	});

	test("a missed phrase examines nothing", async () => {
		const { ops, result } = await profiled(() => globalSearch("qwertyuiop"));
		expect(result.every((s) => s.items.length === 0)).toBe(true);
		for (const op of ops) {
			if (String(op.ns).endsWith(".profiles")) {
				expect(op.docsExamined ?? 0).toBe(0);
			}
		}
	});
});

describe("withSearchSlot", () => {
	test("refuses beyond the cap with 503 SEARCH_BUSY + Retry-After", async () => {
		let release: () => void = () => undefined;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		const first = withSearchSlot(() => gate, 1);
		expect(searchesRunning()).toBe(1);
		const second = withSearchSlot(() => Promise.resolve("x"), 1);
		await expect(second).rejects.toBeInstanceOf(SearchBusy);
		await expect(second).rejects.toMatchObject({
			code: "SEARCH_BUSY",
			retryAfterSeconds: 1,
			status: 503,
		});
		release();
		await first;
		expect(searchesRunning()).toBe(0);
		expect(await withSearchSlot(() => Promise.resolve("ok"), 1)).toBe("ok");
	});
});
