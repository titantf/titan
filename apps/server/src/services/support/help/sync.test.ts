// Help center content pack sync (job "help-center-sync").
// bun test apps/server/src/services/support/help/sync.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	HelpArticleModel,
	HelpCategoryModel,
	mongoose,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { HELP_PACK_ARTICLES, HELP_PACK_CATEGORIES } from "./pack";
import { syncHelpCenter } from "./sync";

setDefaultTimeout(60_000);

const OLD = new Date("2021-03-01T00:00:00Z");
const legacyPick = HELP_PACK_ARTICLES.find((a) => a.legacy);
const newPick = HELP_PACK_ARTICLES.find((a) => !a.legacy);

let users = 0;
async function addUser(role: string) {
	const _id = new mongoose.Types.ObjectId();
	users += 1;
	await UserModel.collection.insertOne({
		_id,
		createdAt: new Date(),
		email: `${_id.toHexString()}@steam.invalid`,
		emailVerified: false,
		name: `${role} user`,
		role,
		steamId: String(76_561_198_700_000_000n + BigInt(users)),
		updatedAt: new Date(),
	});
	return _id;
}

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(SERVER_TEST_DB_URL);
	// Only the three models this suite touches: building every model's
	// indexes takes minutes on a busy local disk.
	await resetTestDatabase(mongoose.connection, [
		HelpArticleModel,
		HelpCategoryModel,
		UserModel,
	]);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		HelpArticleModel.deleteMany({}),
		HelpCategoryModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
});

describe("help center pack", () => {
	test("pack is well formed: unique slugs and numbers, known topics", () => {
		const slugs = new Set(HELP_PACK_ARTICLES.map((a) => a.slug));
		const numbers = new Set(HELP_PACK_ARTICLES.map((a) => a.number));
		const keys = new Set(HELP_PACK_CATEGORIES.map((c) => c.key));
		expect(slugs.size).toBe(HELP_PACK_ARTICLES.length);
		expect(numbers.size).toBe(HELP_PACK_ARTICLES.length);
		for (const a of HELP_PACK_ARTICLES) {
			expect(keys.has(a.category)).toBe(true);
			expect(Number.isNaN(Date.parse(a.revised))).toBe(false);
			expect(a.content.trim().length).toBeGreaterThan(0);
			expect(a.legacy ? a.number < 101 : a.number >= 101).toBe(true);
		}
		for (const key of keys) {
			expect(HELP_PACK_ARTICLES.some((a) => a.category === key)).toBe(true);
		}
	});
});

describe("syncHelpCenter", () => {
	test("empty database without staff: creates nothing, reports it", async () => {
		const result = await syncHelpCenter();
		expect(result.created).toBe(0);
		expect(result.noAuthor).toBe(true);
		expect(await HelpArticleModel.countDocuments()).toBe(0);
	});

	test("writes every article once; a second run is a no-op", async () => {
		const rootId = await addUser("root");
		const first = await syncHelpCenter();
		expect(first.created).toBe(HELP_PACK_ARTICLES.length);
		expect(first.categoriesCreated).toBe(HELP_PACK_CATEGORIES.length);
		const docs = await HelpArticleModel.find().lean();
		expect(docs).toHaveLength(HELP_PACK_ARTICLES.length);
		expect(docs.every((d) => d.status === "published")).toBe(true);
		expect(docs.every((d) => String(d.authorId) === String(rootId))).toBe(true);
		const second = await syncHelpCenter();
		expect(second).toMatchObject({ created: 0, updated: 0 });
		expect(second.unchanged).toBe(HELP_PACK_ARTICLES.length);
	});

	test("rewrites a legacy article and renames its legacy topic", async () => {
		if (!legacyPick) {
			return;
		}
		await addUser("admin");
		const pack = HELP_PACK_CATEGORIES.find(
			(c) => c.key === legacyPick.category
		);
		const oldName = pack?.legacyNames[0] ?? pack?.name ?? "Old";
		const cat = await HelpCategoryModel.create({ legacyId: 1, name: oldName });
		const authorId = new mongoose.Types.ObjectId();
		await HelpArticleModel.create({
			authorId,
			categoryId: cat._id,
			content: "old text",
			editedAt: OLD,
			legacyId: legacyPick.number,
			number: legacyPick.number,
			status: "published",
			title: "Old title",
			views: 42,
		});
		await syncHelpCenter();
		const doc = await HelpArticleModel.findOne({
			number: legacyPick.number,
		}).lean();
		expect(doc?.title).toBe(legacyPick.title);
		expect(doc?.content).toBe(legacyPick.content);
		expect(doc?.views).toBe(42);
		expect(String(doc?.authorId)).toBe(String(authorId));
		expect(String(doc?.categoryId)).toBe(String(cat._id));
		const renamed = await HelpCategoryModel.findById(cat._id).lean();
		expect(renamed?.name).toBe(pack?.name);
	});

	test("keeps a staff edit and a staff rejection", async () => {
		if (!newPick) {
			return;
		}
		await addUser("root");
		await syncHelpCenter();
		await HelpArticleModel.updateOne(
			{ slug: newPick.slug },
			{ $set: { content: "staff text", editedAt: new Date() } }
		);
		await syncHelpCenter();
		const edited = await HelpArticleModel.findOne({ slug: newPick.slug });
		expect(edited?.content).toBe("staff text");

		await HelpArticleModel.updateOne(
			{ slug: newPick.slug },
			{ $set: { editedAt: OLD, status: "rejected" } }
		);
		await syncHelpCenter();
		const rejected = await HelpArticleModel.findOne({ slug: newPick.slug });
		expect(rejected?.status).toBe("rejected");
		expect(rejected?.content).toBe(newPick.content);
	});

	test("an unedited copy follows the pack's text without a new revision", async () => {
		if (!newPick) {
			return;
		}
		await addUser("root");
		await syncHelpCenter();
		const stored = { slug: newPick.slug };
		const old = `[Docs](https://${["hype-docs", "titan", "tf"].join(".")}/docs)`;
		// The text an earlier build wrote, same revision (#446).
		await HelpArticleModel.updateOne(stored, {
			$set: { categoryId: null, content: old },
		});
		expect(await syncHelpCenter()).toMatchObject({
			created: 0,
			unchanged: HELP_PACK_ARTICLES.length - 1,
			updated: 1,
		});
		const doc = await HelpArticleModel.findOne(stored).lean();
		expect(doc?.content).toBe(newPick.content);
		expect(doc?.editedAt).toEqual(new Date(newPick.revised));
		// Staff moves between topics stay: only the text follows.
		expect(doc?.categoryId).toBeNull();
		expect(await syncHelpCenter()).toMatchObject({ updated: 0 });
	});

	test("re-applies after the legacy import puts the old text back", async () => {
		if (!legacyPick) {
			return;
		}
		await addUser("root");
		await syncHelpCenter();
		await HelpArticleModel.collection.updateOne(
			{ number: legacyPick.number },
			{
				$set: { content: "old text", editedAt: OLD, status: "published" },
				$unset: { slug: "" },
			}
		);
		const result = await syncHelpCenter();
		expect(result.updated).toBe(1);
		const doc = await HelpArticleModel.findOne({ number: legacyPick.number });
		expect(doc?.content).toBe(legacyPick.content);
		expect(doc?.slug).toBe(legacyPick.slug);
	});

	test("a new article whose number is taken gets the next free number", async () => {
		if (!newPick) {
			return;
		}
		await addUser("root");
		await HelpArticleModel.create({
			authorId: new mongoose.Types.ObjectId(),
			content: "player article",
			number: newPick.number,
			status: "published",
			title: "Player article",
		});
		await syncHelpCenter();
		const doc = await HelpArticleModel.findOne({ slug: newPick.slug }).lean();
		expect(doc?.number).not.toBe(newPick.number);
		const player = await HelpArticleModel.findOne({
			number: newPick.number,
		}).lean();
		expect(player?.title).toBe("Player article");
	});
});
