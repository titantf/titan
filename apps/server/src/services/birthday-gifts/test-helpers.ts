// Shared setup of the birthday gift test files: players with an account, a
// profile and a birthday; friendships of a chosen age; catalogue
// items and copies; and the item census every conservation check uses.
import { afterAll, beforeAll } from "bun:test";
import { DomainError } from "@hype/contracts/errors";
import {
	BanModel,
	BirthdayGiftModel,
	FollowModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { GiftActor } from "./common";

export type Oid = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

/** A moment in 2026, UTC. */
export const at = (month: number, day: number, hour = 12, minute = 0): Date =>
	new Date(Date.UTC(2026, month - 1, day, hour, minute));

export function setupGiftDb(): void {
	beforeAll(async () => {
		if (mongoose.connection.readyState === 0) {
			await mongoose.connect(SERVER_TEST_DB_URL);
		} else {
			await mongoose.connection.asPromise();
		}
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}

/**
 * The error code a call ends with, or "OK": the gift's own refusals and the
 * transfer guard's (`BANNED`, `PARTNER_BANNED`) are all DomainErrors.
 */
export const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (error) {
		if (error instanceof DomainError) {
			return error.code;
		}
		throw error;
	}
	return "OK";
};

let steamSeq =
	76_561_198_200_000_000n + BigInt(Math.floor(Math.random() * 1e6));

export interface TestPlayer extends GiftActor {
	userId: string;
}

export async function makePlayer({
	birthday,
	name,
	privateProfile = false,
	timezone,
}: {
	birthday?: { day: number; month: number } | null;
	name?: string;
	privateProfile?: boolean;
	timezone?: string;
} = {}): Promise<TestPlayer> {
	steamSeq += 1n;
	const steamId = String(steamSeq);
	const display = name ?? `player-${steamId.slice(-5)}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: display,
		role: "user",
		steamId,
	});
	await ProfileModel.create({
		avatar: `https://avatars.example/${steamId}.jpg`,
		...(birthday ? { birthday } : {}),
		name: display,
		settings: { privateProfile, ...(timezone ? { timezone } : {}) },
		steamId,
		userId: user._id as Oid,
	});
	return { name: display, steamId, userId: String(user._id) };
}

export const oid = (player: { userId: string }): Oid =>
	new mongoose.Types.ObjectId(player.userId);

/** Follows both ways, `daysAgo` days before `now`. */
export async function befriend(
	a: { userId: string },
	b: { userId: string },
	daysAgo: number,
	now: Date
): Promise<void> {
	const createdAt = new Date(now.getTime() - daysAgo * DAY_MS);
	await FollowModel.create([
		{ createdAt, followeeId: oid(b), followerId: oid(a) },
		{ createdAt, followeeId: oid(a), followerId: oid(b) },
	]);
}

export async function ban(player: { steamId: string }): Promise<void> {
	await BanModel.create({
		permanent: true,
		reason: "test",
		steamId: player.steamId,
	});
}

export async function makeItem({
	fn = "",
	type = "Trail",
}: {
	fn?: string;
	type?: string;
} = {}): Promise<Oid> {
	const item = await StoreItemModel.create({
		function: fn,
		name: `Item ${new mongoose.Types.ObjectId().toString().slice(-6)}`,
		price: 1000,
		quality: "Rare",
		type,
	});
	return item._id;
}

/** Put `count` copies of an item into a player's inventory; returns the row ids. */
export async function give(
	player: TestPlayer,
	itemId: Oid,
	count = 1,
	extra: Record<string, unknown> = {}
): Promise<string[]> {
	const rows = await InventoryItemModel.insertMany(
		Array.from({ length: count }, () => ({
			itemId,
			steamId: player.steamId,
			userId: player.userId,
			...extra,
		}))
	);
	return rows.map((r) => String(r._id));
}

/** The inventory row ids a player holds now. */
export async function inventoryOf(player: {
	userId: string;
}): Promise<string[]> {
	const rows = await InventoryItemModel.find(
		{ userId: player.userId },
		{ _id: 1 }
	).lean();
	return rows.map((r) => String(r._id)).sort();
}

/**
 * Where every item copy is: `inv:<userId>` or `gift:<id>` (wrapped). Throws
 * when one copy is in two places; the size is the number of copies.
 */
export async function census(): Promise<Map<string, string>> {
	const where = new Map<string, string>();
	const put = (id: string, place: string) => {
		const seen = where.get(id);
		if (seen) {
			throw new Error(`item ${id} is in two places: ${seen} and ${place}`);
		}
		where.set(id, place);
	};
	const [rows, gifts] = await Promise.all([
		InventoryItemModel.find({}, { userId: 1 }).lean(),
		BirthdayGiftModel.find({ state: "wrapped" }, { items: 1 }).lean(),
	]);
	for (const row of rows) {
		put(String(row._id), `inv:${String(row.userId)}`);
	}
	for (const gift of gifts) {
		for (const item of gift.items) {
			put(String(item.inventoryItemId), `gift:${String(gift._id)}`);
		}
	}
	return where;
}

/**
 * A sender and a receiver who have been friends for 10 days, the receiver's
 * birthday on `now` (UTC).
 */
export async function birthdayPair(now: Date) {
	const date = new Date(now);
	const receiver = await makePlayer({
		birthday: { day: date.getUTCDate(), month: date.getUTCMonth() + 1 },
		name: "Birthday Kid",
	});
	const sender = await makePlayer({ name: "Pal" });
	await befriend(sender, receiver, 10, now);
	return { receiver, sender };
}
