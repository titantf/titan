// The win of The Hunt (#387): all nine cards, paid once, one winner; cards
// passed on by trade count; and what a hunt needs to start.
//
// Run: bun test src/services/hunt/claim.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	HUNT_CARD_COUNT,
	HUNT_GEMS,
	HUNT_TITLE_KEY,
	staffHuntsSchema,
} from "@hype/contracts/hunt";
import {
	HuntModel,
	InventoryItemModel,
	LedgerEntryModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	TitleGrantModel,
} from "@hype/db";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { grantItems } from "../inventory/items";
import {
	cancelHunt,
	createHunt,
	editHunt,
	staffHunts,
	startHunt,
} from "./admin";
import { claimHunt } from "./claim";
import {
	findCard,
	HUNT_TEST_MODELS,
	handOver,
	huntRow,
	makePlayer,
	makePrize,
	type Player,
	runHunt,
	STAFF,
} from "./hunt.fixtures";
import { announceWin } from "./notices";
import { myHunt, publicHunt } from "./view";

setDefaultTimeout(30_000);

const SAM = "76561198358700101";
const KIM = "76561198358700102";

let app: App;
let sam: Player;
let kim: Player;

const gemsOf = async (player: Player) =>
	(await ProfileModel.findOne({ userId: player.userId }).lean())?.gems ?? 0;

const copiesOf = async (player: Player, itemId: Player["userId"]) =>
	await InventoryItemModel.countDocuments({ itemId, userId: player.userId });

/** Every card up to `last` is found by this player. */
async function findUpTo(player: Player, last: number): Promise<number[]> {
	const serials: number[] = [];
	for (let card = 1; card <= last; card += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one find after the other, as in play
		serials.push(await findCard(player, card));
	}
	return serials;
}

const codeOf = async (work: Promise<unknown>): Promise<string> => {
	try {
		await work;
		return "";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
};

beforeAll(async () => {
	app = await setupGameTests(HUNT_TEST_MODELS);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sam = await makePlayer(SAM);
	kim = await makePlayer(KIM);
});

describe("winning", () => {
	test("all nine cards give the prize, the gems and the title, once", async () => {
		const { number, prize } = await runHunt();
		await findUpTo(sam, HUNT_CARD_COUNT);
		expect((await publicHunt()).hunt?.now.phase).toBe("race");
		const before = await gemsOf(sam);

		const won = await claimHunt(sam, number);
		expect(won).toMatchObject({
			gems: HUNT_GEMS,
			hunt: number,
			repeated: false,
		});
		expect(won.prize?.itemId).toBe(String(prize));
		const again = await claimHunt(sam, number);
		expect(again).toMatchObject({ hunt: number, repeated: true });

		expect(await gemsOf(sam)).toBe(before + HUNT_GEMS);
		expect(await copiesOf(sam, prize)).toBe(1);
		expect(await LedgerEntryModel.countDocuments({ reason: "hunt.win" })).toBe(
			1
		);
		expect(
			await TitleGrantModel.countDocuments({
				key: HUNT_TITLE_KEY,
				removedAt: null,
				userId: sam.userId,
			})
		).toBe(1);
		expect(await NotificationModel.countDocuments({ type: "hunt.won" })).toBe(
			1
		);
		expect((await publicHunt()).hunt).toMatchObject({
			now: { phase: "over" },
			state: "won",
			winner: { steamId: SAM },
		});
	});

	test("pressed five times at once it pays once", async () => {
		const { number, prize } = await runHunt();
		await findUpTo(sam, HUNT_CARD_COUNT);
		const results = await Promise.all(
			Array.from({ length: 5 }, () => claimHunt(sam, number))
		);
		expect(results.filter(({ repeated }) => !repeated)).toHaveLength(1);
		expect(await gemsOf(sam)).toBe(HUNT_GEMS);
		expect(await copiesOf(sam, prize)).toBe(1);
	});

	test("without all nine it is refused and pays nothing", async () => {
		const { number, prize } = await runHunt();
		await findUpTo(sam, HUNT_CARD_COUNT - 1);
		expect(await codeOf(claimHunt(sam, number))).toBe("HUNT_CARDS_MISSING");
		// Another copy of a card is not the card that was found.
		const itemId = (await publicHunt()).hunt?.cards[8]?.itemId;
		const last = await StoreItemModel.findById(itemId).lean();
		if (!last) {
			throw new Error("no ninth card");
		}
		await grantItems(sam, last._id, 1, undefined, {
			cause: { origin: "staff" },
		});
		expect(await codeOf(claimHunt(sam, number))).toBe("HUNT_CARDS_MISSING");
		expect(await gemsOf(sam)).toBe(0);
		expect(await copiesOf(sam, prize)).toBe(0);
		expect((await huntRow(number)).state).toBe("running");
	});

	test("cards passed on by trade count for who holds them now", async () => {
		const { number } = await runHunt();
		const serials = await findUpTo(sam, HUNT_CARD_COUNT);
		await Promise.all(serials.map((serial) => handOver(serial, kim)));
		expect(await myHunt(sam.userId)).toEqual({
			held: [],
			hunt: number,
			leaves: [],
		});
		expect((await myHunt(kim.userId)).held).toHaveLength(HUNT_CARD_COUNT);
		expect(await codeOf(claimHunt(sam, number))).toBe("HUNT_CARDS_MISSING");
		expect((await claimHunt(kim, number)).repeated).toBe(false);
		expect((await huntRow(number)).winner?.steamId).toBe(KIM);
		expect(await codeOf(claimHunt(sam, number))).toBe("HUNT_OVER");
	});

	test("a card wrapped as a present does not count", async () => {
		const { number } = await runHunt();
		const [serial] = await findUpTo(sam, HUNT_CARD_COUNT);
		await InventoryItemModel.collection.updateOne(
			{ serial },
			{ $set: { wrap: { at: new Date() } } }
		);
		expect(await codeOf(claimHunt(sam, number))).toBe("HUNT_CARDS_MISSING");
	});

	test("Discord gets one post about the win", async () => {
		const { number } = await runHunt();
		const keys: string[] = [];
		const post: Parameters<typeof announceWin>[1] = (_feed, key) => {
			keys.push(key);
			return Promise.resolve("off" as const);
		};
		expect(await announceWin(new Date(), post)).toBeNull();
		await findUpTo(sam, HUNT_CARD_COUNT);
		await claimHunt(sam, number);
		expect(await announceWin(new Date(), post)).toBe(number);
		expect(keys).toEqual([`hunt:${number}:won`]);
	});
});

describe("what staff do", () => {
	const write = (prizeItemId: string | null) =>
		createHunt(STAFF, {
			gapMinutes: 60,
			name: "A hunt",
			prizeItemId,
			theme: "cards",
		});

	test("no start without an Iconic prize that nobody has", async () => {
		await write(null);
		expect(await codeOf(startHunt(STAFF, 1))).toBe("CONFLICT");
		const rare = String(await makePrize("Plain Trail", "Rare"));
		expect(await codeOf(editHunt(STAFF, 1, { prizeItemId: rare }))).toBe(
			"BAD_REQUEST"
		);
		const prize = await makePrize();
		await editHunt(STAFF, 1, { prizeItemId: String(prize) });
		await grantItems(kim, prize, 1, undefined, { cause: { origin: "staff" } });
		expect(await codeOf(startHunt(STAFF, 1))).toBe("CONFLICT");
		expect((await huntRow()).state).toBe("draft");
		expect((await staffHunts()).prizes).toEqual([]);
	});

	test("an item sold for gems is no prize (#233)", async () => {
		await write(null);
		const prize = String(await makePrize());
		await StoreItemModel.updateOne(
			{ _id: prize },
			{ $set: { currency: "gems", currencyPrice: 200 } }
		);
		expect(await codeOf(editHunt(STAFF, 1, { prizeItemId: prize }))).toBe(
			"BAD_REQUEST"
		);
		expect((await staffHunts()).prizes).toEqual([]);
	});

	test("a start is logged, and only one hunt runs", async () => {
		await runHunt();
		const second = String(await makePrize("Second Trail"));
		await write(second);
		expect(await codeOf(startHunt(STAFF, 2))).toBe("CONFLICT");
		expect(await codeOf(editHunt(STAFF, 1, { gapMinutes: 30 }))).toBe(
			"CONFLICT"
		);
		await cancelHunt(STAFF, 1);
		const answer = await startHunt(STAFF, 2);
		staffHuntsSchema.parse(answer);
		expect(answer.hunts.map(({ state }) => state)).toEqual([
			"running",
			"cancelled",
		]);
		expect(await HuntModel.countDocuments({ state: "running" })).toBe(1);
		// Written, started, written, ended, started.
		expect(await ServerLogModel.countDocuments()).toBe(5);
	});

	test("nobody without a staff role reaches the staff routes", async () => {
		for (const [path, method] of [
			["/api/admin/hunts", "GET"],
			["/api/admin/hunts/1/start", "POST"],
			["/api/admin/hunts/cards", "GET"],
			["/api/admin/hunts/settings", "PUT"],
			["/api/hunt/mine", "GET"],
			["/api/hunt/claim", "POST"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await app.request(path, { method });
			expect(res.status).toBeGreaterThanOrEqual(400);
			expect(res.status).toBeLessThan(404);
		}
		const open = await app.request("/api/hunt");
		expect(open.status).toBe(200);
		expect(await open.json()).toEqual({
			hunt: null,
			next: null,
			returnDays: null,
		});
	});
});
