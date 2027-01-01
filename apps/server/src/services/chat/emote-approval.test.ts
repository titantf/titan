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
	ChatQuotaLockModel,
	EmoteFavouriteModel,
	EmoteModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	ensureEmoteCache,
	hasEmoteImage,
	invalidateEmoteCache,
} from "../core/format";
import { emoteExists, emotePicker, findEmotesByNames } from "../forum/emotes";
import { ObjectId } from "./db";
import {
	approveEmote,
	countWaitingEmotes,
	rejectEmote,
} from "./emote-approval";
import {
	type ChatActor,
	createEmote,
	deleteEmote,
	emoteQuota,
	favouriteEmote,
	listEmotes,
	listWaitingEmotes,
	resolveEmotes,
} from "./emotes";
import { ChatError } from "./errors";
import { EMOTE_DELETE_WINDOW_MS } from "./format";

const DB_URL = process.env.CHAT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

let seq = 0;
const actor = (role = "user"): ChatActor => {
	seq += 1;
	return {
		plusUntil: null,
		role,
		steamId: String(76_561_198_100_000_000n + BigInt(seq)),
		userId: String(new ObjectId()),
	};
};

const staffOf = (mod: ChatActor) => ({
	id: mod.userId,
	name: "Mod",
	steamId: mod.steamId,
});

const add = (by: ChatActor, name: string) =>
	createEmote(by, { description: "", image: `https://x/${name}.png`, name });

const codeOf = (run: Promise<unknown>) =>
	run.then(
		() => null,
		(error) => (error instanceof ChatError ? error.code : String(error))
	);

const names = (rows: { name: string }[]) => rows.map((r) => r.name);

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ChatQuotaLockModel,
			EmoteModel,
			EmoteFavouriteModel,
			NotificationModel,
			ProfileModel,
			ServerLogModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all([
		EmoteModel.deleteMany({}),
		EmoteFavouriteModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

describe("emote approval (#529)", () => {
	test("a player's emote works nowhere until staff approve it", async () => {
		const [player, other, mod] = [actor(), actor(), actor("mod")];
		const { id, waiting } = await add(player, "fresh");
		expect(waiting).toBe(true);
		expect(await listEmotes(player)).toEqual([]);
		expect(await resolveEmotes([":fresh:"])).toEqual({});
		expect((await findEmotesByNames(["fresh"])).size).toBe(0);
		expect((await emotePicker(player.userId)).mine).toEqual([]);
		expect(await emoteExists(id)).toBe(false);
		expect(await codeOf(favouriteEmote(other, id))).toBe("NOT_FOUND");
		// The name and the slot are taken all the same.
		expect(await codeOf(add(other, "Fresh"))).toBe("EMOTE_EXISTS");
		expect((await emoteQuota(player)).used).toBe(1);

		await approveEmote(staffOf(mod), id);
		expect(names(await listEmotes(other))).toEqual(["fresh"]);
		expect(await resolveEmotes([":fresh:"])).toEqual({
			fresh: "https://x/fresh.png",
		});
		expect(await emoteExists(id)).toBe(true);
		expect(await countWaitingEmotes()).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.userId,
				type: "emote.approved",
			})
		).toBe(1);
		expect(await ServerLogModel.countDocuments({})).toBe(1);
	});

	test("only its creator and staff see a waiting emote", async () => {
		const [player, other, mod] = [actor(), actor(), actor("mod")];
		await add(player, "one");
		await add(other, "two");
		expect(await listWaitingEmotes(null)).toEqual([]);
		expect(names(await listWaitingEmotes(player))).toEqual(["one"]);
		expect(names(await listWaitingEmotes(mod))).toEqual(["one", "two"]);
		expect(await countWaitingEmotes()).toBe(2);
	});

	test("a rejection deletes it and tells the player why", async () => {
		const [player, mod] = [actor(), actor("mod")];
		const { id } = await add(player, "blurry");
		await rejectEmote(staffOf(mod), id, "Not a clear picture");
		expect(await EmoteModel.countDocuments({})).toBe(0);
		const notice = await NotificationModel.findOne({
			recipientId: player.userId,
		}).lean();
		expect(notice?.type).toBe("emote.rejected");
		expect(notice?.message).toContain("Not a clear picture");
		const log = await ServerLogModel.findOne({}).lean();
		expect(log?.message).toContain("https://x/blurry.png");
	});

	test("one emote is decided once", async () => {
		const [player, mod] = [actor(), actor("mod")];
		const { id } = await add(player, "race");
		const codes = await Promise.all([
			codeOf(approveEmote(staffOf(mod), id)),
			codeOf(rejectEmote(staffOf(mod), id, "Too late")),
		]);
		expect(codes.filter((c) => c === null)).toHaveLength(1);
		expect(codes).toContain("EMOTE_DECIDED");
		expect(await NotificationModel.countDocuments({})).toBe(1);
	});

	test("staff emotes and older emotes work at once", async () => {
		const mod = actor("mod");
		expect((await add(mod, "staff")).waiting).toBe(false);
		await EmoteModel.collection.insertOne({
			createdAt: new Date(),
			image: "https://x/old.png",
			name: "old",
			steamId: "1",
		});
		expect(names(await listEmotes(null)).toSorted()).toEqual(["old", "staff"]);
		expect(await countWaitingEmotes()).toBe(0);
	});

	test("the creator can delete it for as long as it waits", async () => {
		const [player, other] = [actor(), actor()];
		const { id } = await add(player, "nevermind");
		const now = new Date(Date.now() + EMOTE_DELETE_WINDOW_MS * 5);
		expect(await codeOf(deleteEmote(other, id, { now }))).toBe("FORBIDDEN");
		await deleteEmote(player, id, { now });
		expect(await EmoteModel.countDocuments({})).toBe(0);
	});

	test("a deleted emote is no longer drawn in posts", async () => {
		const mod = actor("mod");
		const { id } = await add(mod, "shown");
		invalidateEmoteCache();
		await ensureEmoteCache();
		expect(hasEmoteImage("shown")).toBe(true);
		await deleteEmote(mod, id, { moderator: true });
		await ensureEmoteCache();
		expect(hasEmoteImage("shown")).toBe(false);
	});

	test("staff deleting someone else's emote is one row in the staff log", async () => {
		const [player, mod] = [actor(), actor("mod")];
		const moderator = { moderator: true };
		await deleteEmote(player, (await add(player, "mine")).id);
		await deleteEmote(mod, (await add(mod, "staffs")).id, moderator);
		expect(await ServerLogModel.countDocuments({})).toBe(0);

		await deleteEmote(mod, (await add(player, "rude")).id, moderator);
		const rows = await ServerLogModel.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(String(rows[0]?.actorId)).toBe(mod.userId);
		expect(rows[0]?.undo).toBeUndefined();
		expect(rows[0]?.message).toContain(
			`deleted the emote :rude: (https://x/rude.png) of ${player.steamId}`
		);
	});
});
