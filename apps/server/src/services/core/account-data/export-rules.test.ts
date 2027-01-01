// The account export holds nothing that only staff may see, and does not tell
// a player who blocked them (#4366).
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	BanAppealModel,
	BirthdayGiftModel,
	BlockModel,
	ChatMessageModel,
	ExchangeOrderModel,
	FollowModel,
	FortuneBoardModel,
	GameJackpotRoundModel,
	InventoryItemModel,
	ItemHistoryModel,
	mongoose,
	PlayerContractModel,
	SponsoredServerModel,
	StrikeModel,
	SupportTicketModel,
	UserModel,
} = await import("@hype/db");
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const { buildAccountExport } = await import("./export");
const { EXPORT_HIDDEN, EXPORT_OWN_ROWS } = await import("./export-rules");
const { accountPlans, EXPORT_SKIP } = await import("./policy");

setDefaultTimeout(60_000);

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const STAFF_ONLY = "only-for-staff";

let seq = 0;
async function makeUser() {
	seq += 1;
	const steamId = String(76_561_198_650_000_000n + BigInt(seq));
	return await createProfileUser(
		{ auth },
		{ name: `exporter-${seq}`, role: "user", steamId }
	);
}

const exportOf = (user: { id: string; steamId: string }) =>
	buildAccountExport({
		createdAt: null,
		name: "exporter",
		role: "user",
		steamId: user.steamId,
		userId: user.id,
	});

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("an export", () => {
	test("has the player's appeal, strike and ticket without staff's notes", async () => {
		const user = await makeUser();
		const mine = { steamId: user.steamId, userId: oid(user.id) };
		const now = new Date();
		await BanAppealModel.collection.insertOne({
			...mine,
			decisionNote: STAFF_ONLY,
			lastMessageAt: now,
			message: "please unban me",
			notes: [{ authorId: new mongoose.Types.ObjectId(), text: STAFF_ONLY }],
			number: 1,
			status: "new",
		});
		await StrikeModel.collection.insertOne({
			...mine,
			confirmReason: STAFF_ONLY,
			createdAt: now,
			evidence: STAFF_ONLY,
			reason: "spam in chat",
			removeReason: STAFF_ONLY,
			source: "staff",
		});
		await SupportTicketModel.collection.insertOne({
			...mine,
			category: "other",
			message: "my item is gone",
			number: 2,
			priority: "high",
			subject: "Lost item",
			tags: [STAFF_ONLY],
		});
		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		const text = JSON.stringify(file);
		for (const own of ["please unban me", "spam in chat", "my item is gone"]) {
			expect(text).toContain(own);
		}
		expect(text).not.toContain(STAFF_ONLY);
		expect(file.collections.support_tickets?.rows[0]).not.toHaveProperty(
			"priority"
		);
	});

	test("has a gift, a sponsored server and the account without staff's notes", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		await BirthdayGiftModel.collection.insertOne({
			birthdayYear: 2026,
			items: [],
			note: "happy birthday",
			receiverId: oid(other.id),
			receiverSteamId: other.steamId,
			returnedNote: STAFF_ONLY,
			returnedReason: "staff",
			senderId: oid(user.id),
			senderSteamId: user.steamId,
			state: "returned",
		});
		await SponsoredServerModel.collection.insertOne({
			active: true,
			gameServerId: new mongoose.Types.ObjectId(),
			note: STAFF_ONLY,
			source: "adopted",
			steamId: user.steamId,
			userId: oid(user.id),
		});
		await UserModel.collection.updateOne(
			{ _id: oid(user.id) },
			{ $set: { seasonExcluded: true, seasonExcludedReason: STAFF_ONLY } }
		);
		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		for (const name of ["birthday_gifts", "sponsored_servers", "user"]) {
			expect(file.collections[name]?.count).toBe(1);
		}
		const text = JSON.stringify(file);
		expect(text).toContain("happy birthday");
		expect(text).not.toContain(STAFF_ONLY);
	});

	test("has rows with only one of the player's two ids, and gifts they gave", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		const [me, them] = [oid(user.id), oid(other.id)];
		const itemId = new mongoose.Types.ObjectId();
		await InventoryItemModel.collection.insertMany([
			{ itemId, quantity: 1, steamId: user.steamId, userId: me },
			{ itemId, quantity: 1, steamId: user.steamId },
			{ itemId, quantity: 1, steamId: other.steamId, userId: them },
		]);
		await ChatMessageModel.collection.insertMany([
			{ channel: "global", message: "by steam", steamId: user.steamId },
			{ channel: "global", message: "by account", steamId: null, userId: me },
			{ channel: "global", message: "not mine", steamId: other.steamId },
		]);
		await ItemHistoryModel.collection.insertOne({
			at: new Date(),
			event: "traded",
			fromUserId: me,
			itemId,
			location: "inventory",
			seq: 0,
			serial: 4579,
			toUserId: them,
			userIds: [me, them],
		});
		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		expect(file.collections.store_inventory?.count).toBe(2);
		expect(file.collections.chat_messages?.count).toBe(2);
		expect(file.collections.item_history?.count).toBe(1);
		expect(JSON.stringify(file)).not.toContain(other.id);
	});

	test("does not tell what is inside a present that is still wrapped", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		const [me, them] = [oid(user.id), oid(other.id)];
		const newId = () => new mongoose.Types.ObjectId();
		const [surprise, opened, sent] = [newId(), newId(), newId()];
		const gift = (itemId: typeof me, state: string, mine = false) => ({
			birthdayYear: 2026,
			items: [{ itemId, quantity: 1 }],
			note: `note of ${itemId}`,
			receiverId: mine ? them : me,
			receiverSteamId: mine ? other.steamId : user.steamId,
			senderId: mine ? me : them,
			senderSteamId: mine ? user.steamId : other.steamId,
			state,
		});
		await BirthdayGiftModel.collection.insertMany([
			gift(surprise, "wrapped"),
			{ ...gift(opened, "opened"), birthdayYear: 2025 },
			gift(sent, "wrapped", true),
		]);
		const [given, own] = [newId(), newId()];
		const copy = (itemId: typeof me, by: typeof me, serial: number) => ({
			itemId,
			quantity: 1,
			serial,
			steamId: user.steamId,
			userId: me,
			wrap: { at: new Date(), by },
		});
		await InventoryItemModel.collection.insertMany([
			copy(given, them, 6448),
			copy(own, me, 6449),
		]);

		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		const gifts = JSON.stringify(
			file.collections.birthday_gifts?.rows.map((row) => row.items ?? null)
		);
		expect(gifts).not.toContain(String(surprise));
		expect(gifts).toContain(String(opened));
		expect(gifts).toContain(String(sent));
		expect(JSON.stringify(file)).toContain(`note of ${surprise}`);

		const copies = file.collections.store_inventory?.rows ?? [];
		expect(copies).toHaveLength(2);
		expect(copies.flatMap((row) => row.serial ?? [])).toEqual([6449]);
		const text = JSON.stringify(copies);
		expect(text).not.toContain(String(given));
		expect(text).toContain(String(own));
	});

	test("does not name the staff who checked an order or a contract", async () => {
		const user = await makeUser();
		const now = new Date();
		const staffId = new mongoose.Types.ObjectId();
		await ExchangeOrderModel.collection.insertOne({
			createdAt: now,
			steamId: user.steamId,
			tradeLookup: {
				at: now,
				byId: staffId,
				byName: STAFF_ONLY,
				note: STAFF_ONLY,
			},
			userId: oid(user.id),
		});
		await PlayerContractModel.collection.insertOne({
			authorId: oid(user.id),
			authorSteamId: user.steamId,
			review: {
				reason: "the goal is too high",
				reviewedAt: now,
				reviewerId: staffId,
				reviewerName: STAFF_ONLY,
			},
		});
		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		expect(file.collections.exchange_orders?.count).toBe(1);
		const text = JSON.stringify(file);
		expect(text).toContain("the goal is too high");
		expect(text).not.toContain(STAFF_ONLY);
	});

	test("has the player's jackpot rounds without the names of the others", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		const entry = ({ id, steamId }: typeof user, name: string) => ({
			cents: 0,
			coins: 5,
			name,
			steamId,
			userId: oid(id),
		});
		await GameJackpotRoundModel.collection.insertOne({
			entries: [entry(user, "My own name"), entry(other, "Somebody else")],
			status: "drawn",
		});
		const file = await exportOf(user);
		expect(file.failed).toEqual([]);
		const round = file.collections.game_jackpot_rounds?.rows[0];
		expect(round?.entries).toMatchObject([
			{ coins: 5, name: "My own name", steamId: user.steamId },
			{ coins: 5, name: "another player", steamId: "another player" },
		]);
		expect(JSON.stringify(file)).not.toContain("Somebody else");
	});

	test("does not give away a raid that still runs", async () => {
		const user = await makeUser();
		await FortuneBoardModel.collection.insertOne({
			coins: 77,
			pending: { bet: 1, crates: [500, 0, 20], kind: "raid", opened: [] },
			steamId: user.steamId,
			userId: oid(user.id),
		});
		const row = (await exportOf(user)).collections.fortune_boards?.rows[0];
		expect(row).toMatchObject({ coins: 77, pending: { bet: 1, kind: "raid" } });
		expect(row?.pending).not.toHaveProperty("crates");
	});

	test("has whom the player blocked, not who blocked them or said no", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		const [me, them] = [oid(user.id), oid(other.id)];
		await BlockModel.collection.insertMany([
			{ blockedId: them, blockerId: me, createdAt: new Date() },
			{ blockedId: me, blockerId: them, createdAt: new Date() },
		]);
		await FollowModel.collection.insertOne({
			createdAt: new Date(),
			followeeId: them,
			followerId: me,
			friendDeclinedAt: new Date(),
		});
		const { collections } = await exportOf(user);
		const blocks = collections.social_blocks?.rows ?? [];
		expect(blocks.map((row) => row.blockerId)).toEqual([user.id]);
		expect(collections.social_follows?.count).toBe(1);
		expect(collections.social_follows?.rows[0]).not.toHaveProperty(
			"friendDeclinedAt"
		);
	});
});

describe("the rules", () => {
	const plans = new Map(accountPlans().map((plan) => [plan.collection, plan]));

	test("each names a field that exists", () => {
		const unknown = [
			...Object.entries(EXPORT_HIDDEN),
			...Object.entries(EXPORT_OWN_ROWS),
		].flatMap(([collection, paths]) => {
			const schema = plans.get(collection)?.model.schema;
			return paths
				.filter(
					(path) => !schema || schema.pathType(path) === "adhocOrUndefined"
				)
				.map((path) => `${collection}.${path}`);
		});
		expect(unknown).toEqual([]);
	});

	test("what staff write about a ban or a map stays out as a whole", () => {
		for (const name of ["ban_reviews", "workshop_reviews"]) {
			expect(plans.has(name)).toBe(true);
			expect(EXPORT_SKIP.has(name)).toBe(true);
		}
	});
});
