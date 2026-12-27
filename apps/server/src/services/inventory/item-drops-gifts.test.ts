// Gifts in the drops feed (#1061): every way a player is given an item (a
// shop gift, Secret Santa, a birthday gift, a giveaway prize, a staff grant)
// writes a `gift` row that shows whatever its quality, a private giver or
// recipient keeps it off the feed, the summary counts only finds, and the
// backfill writes the rows of earlier gifts once.
import { describe, expect, test } from "bun:test";
import type { DropRow } from "@hype/contracts/item-history";
import { ItemDropModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { giftRef } from "../birthday-gifts/common";
import { buyGiftCard } from "../commerce/shop";
import { parcelRef } from "../secret-santa/parcels";
import { computeDropsSummary, listDrops } from "./drops-views";
import {
	backfillGiftDrops,
	GIFT_DROPS_BACKFILL_ID,
	giftDropId,
} from "./gift-drops-backfill";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";
import { awardHeldItems, holdItems } from "./holds";
import { unwrapFromParcel, wrapInParcel } from "./item-gateway-parcel";
import type { ItemRef } from "./item-history";
import { grantTitanium } from "./titanium";

setupHistoryDb();

/** `giver` wraps `copyId` in a parcel `ref` and it is delivered to `to`. */
async function sendParcel(
	giver: Player,
	to: Player,
	copyId: string,
	ref: ItemRef = parcelRef(new mongoose.Types.ObjectId())
) {
	await withTransaction(async (session) => {
		const wrapped = await wrapInParcel(giver.userId, [copyId], ref, session);
		if (!wrapped) {
			throw new Error("not wrapped");
		}
		await unwrapFromParcel(wrapped, giver.userId, to, ref, session);
	});
}

/** `host` puts `copyId` up in a giveaway and `winner` wins it. */
async function giveaway(host: Player, winner: Player, copyId: string) {
	const ref = { refId: new mongoose.Types.ObjectId(), refType: "Giveaway" };
	await withTransaction(async (session) => {
		await holdItems(host.userId, [copyId], ref, session);
		await awardHeldItems(ref, winner, session);
	});
}

/** A gift row as "giver > player: kind/via". */
const giftText = (row: DropRow) =>
	`${row.gift?.giver?.name ?? "-"} > ${row.player.name}: ${row.gift?.kind}/${row.gift?.via}`;

/** Each gift row, newest first. */
const giftsOf = (rows: readonly DropRow[]) =>
	rows.filter((row) => row.how === "gift").map(giftText);

const feed = async (query: Parameters<typeof listDrops>[0] = {}) =>
	(await listDrops(query, { limit: 30 })).items;

describe("every way of giving shows in the feed", () => {
	test("a Common parcel gift, a giveaway prize and a staff grant are notable gift rows", async () => {
		const santa = await makePlayer("santa");
		const kid = await makePlayer("kid");
		const host = await makePlayer("host");
		const winner = await makePlayer("winner");
		const staff = await makePlayer("admin");
		const lucky = await makePlayer("lucky");
		const hat = await makeStoreItem({ quality: "Common" });
		const sent = await giveCopy(santa, hat._id);
		await sendParcel(santa, kid, sent.id);
		const prize = await giveCopy(host, hat._id);
		await giveaway(host, winner, prize.id);
		const base = await makeStoreItem({ quality: "Legendary" });
		await grantTitanium(staff, lucky, base._id);

		const expected = [
			"- > lucky: staff-grant/staff",
			"host > winner: giveaway/giveaway",
			"santa > kid: gift/secret-santa",
		];
		// The default view (notable rows only) and the Gifts filter alike.
		expect(giftsOf(await feed())).toEqual(expected);
		expect(giftsOf(await feed({ how: "gift" }))).toEqual(expected);
		const gifts = await feed({ how: "gift" });
		expect(gifts.every((row) => row.how === "gift")).toBe(true);
		expect(gifts.find((row) => row.player.name === "kid")).toMatchObject({
			item: { quality: "Common" },
			quantity: 1,
			serial: sent.serial,
		});
		// The recipient's own feed (the home widget's Mine) has the gift too.
		const mine = await feed({ player: kid.steamId, quality: "Common" });
		expect(giftsOf(mine)).toEqual(["santa > kid: gift/secret-santa"]);
	});

	test("a shop gift names the buyer; a birthday gift says what it was for", async () => {
		const buyer = await makePlayer("buyer", { credits: 10_000 });
		const friend = await makePlayer("friend");
		const card = await makeStoreItem({
			function: "Item_Gift5",
			name: "$5 Gift Card",
			price: 500,
			quality: "Common",
		});
		await buyGiftCard(
			buyer.userId,
			String(card._id),
			String(friend.userId),
			crypto.randomUUID()
		);
		const hat = await makeStoreItem({ quality: "Common" });
		const copy = await giveCopy(buyer, hat._id);
		await sendParcel(
			buyer,
			friend,
			copy.id,
			giftRef(new mongoose.Types.ObjectId())
		);
		expect(giftsOf(await feed({ how: "gift" }))).toEqual([
			"buyer > friend: gift/birthday",
			"buyer > friend: gift/shop",
		]);
	});

	test("a parcel that goes back to its giver is no gift", async () => {
		const santa = await makePlayer("santa");
		const hat = await makeStoreItem({ quality: "Common" });
		const kept = await giveCopy(santa, hat._id);
		await sendParcel(santa, santa, kept.id);
		expect(await feed({ how: "gift" })).toEqual([]);
	});
});

describe("privacy", () => {
	test("a private giver or a private recipient keeps the gift off the feed", async () => {
		const hidden = await makePlayer("hidden santa", { privateProfile: true });
		const kid = await makePlayer("kid");
		const santa = await makePlayer("santa");
		const shy = await makePlayer("shy kid", { privateProfile: true });
		const hat = await makeStoreItem({ quality: "Common" });
		const first = await giveCopy(hidden, hat._id);
		await sendParcel(hidden, kid, first.id);
		const second = await giveCopy(santa, hat._id);
		await sendParcel(santa, shy, second.id);

		expect(await feed({ how: "gift" })).toEqual([]);
		expect(await feed({ how: "gift", player: kid.steamId })).toEqual([]);
		expect(giftsOf(await feed())).toEqual([]);
	});

	test("a staff grant never names the staff member", async () => {
		const staff = await makePlayer("admin");
		const lucky = await makePlayer("lucky");
		const base = await makeStoreItem({ quality: "Legendary" });
		await grantTitanium(staff, lucky, base._id);
		const [row] = await feed({ how: "gift" });
		expect(row?.gift).toMatchObject({ giver: null, kind: "staff-grant" });
	});
});

describe("the summary counts finds only", () => {
	test("gifts are not in today's count or the rarest", async () => {
		const santa = await makePlayer("santa");
		const kid = await makePlayer("kid");
		const hat = await makeStoreItem({ quality: "Legendary" });
		const sent = await giveCopy(santa, hat._id);
		await sendParcel(santa, kid, sent.id);

		const summary = await computeDropsSummary(new Date());
		// The unbox of `giveCopy` counts; the gift of the same copy does not.
		expect(summary.today).toBe(1);
		expect(summary.best.map((row) => row.how)).toEqual(["unbox"]);
	});

	test("the website is no server, and no server shows its address (#2873)", async () => {
		const player = await makePlayer("finder");
		const hat = await makeStoreItem({ quality: "Legendary" });
		await giveCopy(player, hat._id);
		const row = await ItemDropModel.findOne().lean();
		const { _id: _row, ...find } = row ?? {};
		const id = new mongoose.Types.ObjectId();
		await ItemDropModel.insertMany([
			{ ...find, serverId: new mongoose.Types.ObjectId("0".repeat(24)) },
			{ ...find, serverId: id, serverName: "203.0.113.10:27015" },
		]);

		const { servers } = await computeDropsSummary(new Date());
		expect(servers).toEqual([
			{ id: String(id), name: "", notable: 1, total: 1 },
		]);
	});
});

describe("backfill", () => {
	test("writes the rows of gifts given before the feed showed them, once", async () => {
		const santa = await makePlayer("santa");
		const kid = await makePlayer("kid");
		const hat = await makeStoreItem({ quality: "Common" });
		const early = await giveCopy(santa, hat._id);
		await sendParcel(santa, kid, early.id);
		// As before the gateway wrote gift rows.
		await ItemDropModel.deleteMany({ how: "gift" });
		// A gift after the change: the gateway's own row, left alone.
		const late = await giveCopy(santa, hat._id);
		await sendParcel(santa, kid, late.id);

		expect(await backfillGiftDrops()).toEqual({ entries: 1, written: 1 });
		const rows = await ItemDropModel.find({ how: "gift" })
			.sort({ _id: 1 })
			.lean();
		expect(rows.map((row) => row.serial)).toEqual([early.serial, late.serial]);
		expect(rows[0]?.gift).toMatchObject({ kind: "gift", via: "secret-santa" });
		expect(rows[0]?.notable).toBe(true);
		expect(giftsOf(await feed({ how: "gift" }))).toEqual([
			"santa > kid: gift/secret-santa",
			"santa > kid: gift/secret-santa",
		]);

		expect(await backfillGiftDrops()).toBeNull();
		expect(await ItemDropModel.countDocuments({ how: "gift" })).toBe(2);
		expect(
			await mongoose.connection
				.collection("data_migrations")
				.findOne({ _id: GIFT_DROPS_BACKFILL_ID as never })
		).not.toBeNull();
	});

	test("a row id comes from the entry: its time first, so the feed keeps its order", () => {
		const at = new Date("2026-12-01T12:00:00.000Z");
		const id = giftDropId({ at, serial: 12_045, seq: 3 });
		expect(id.getTimestamp().toISOString()).toBe(at.toISOString());
		const same = giftDropId({ at, serial: 12_045, seq: 3 });
		const other = giftDropId({ at, serial: 12_046, seq: 3 });
		expect(same.equals(id)).toBe(true);
		expect(other.equals(id)).toBe(false);
	});
});
