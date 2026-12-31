// Trading cards after the legacy import: Series 2 (#350), Series 3 (#903),
// Series 4: Titan EX (#1053), the Series 5 SFM editions of Series 2 and 3
// (#904) and Series 6: Machine Attacks (#247). The ensure job adds each set
// once and keeps it on its definition,
// and the set list, crafting, the collection book and the timer card roll all
// see them. A legend drops its own card, now and then its SFM edition.
import { beforeEach, describe, expect, test } from "bun:test";

import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";
import { rollTradingCard } from "../game/economy/loot";
import { ownCardFilter, resolveDrop } from "../legends/loot-items";
import { rollDefeat, rollLife } from "../legends/loot-roll";
import { listCardSeries } from "./card-list";
import {
	ensureCardSeries,
	RELEASED_CARDS,
	SERIES_2_CARDS,
	SERIES_3_CARDS,
	SERIES_5_CARDS,
	SFM_BASE,
	series3CardId,
	series5LegendCardId,
} from "./card-series";
import { SERIES_4_CARDS, SERIES_4_RANGES } from "./card-series-4";
import { SERIES_6_CARDS, SERIES_6_RANGE } from "./card-series-6";
import { CARD_SERIES } from "./catalog";
import { craftSet } from "./chests";
import { collectionBook } from "./collection-book";
import { COLLECTION_EVENTS } from "./collection-data";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import type { Owner } from "./items";
import { grantItems } from "./testing";

const ART_URL = /^https:\/\/media\.titan\.tf\/cards\/series2\/[a-z0-9_]+\.png$/;
const S3_ART_URL =
	/^https:\/\/titan\.tf\/art\/cards\/series3\/[a-z0-9-]+\.png$/;
const S4_ART_URL =
	/^https:\/\/titan\.tf\/art\/cards\/series4\/[a-z-]+\.png\?v=2$/;
const S4_DESCRIPTION = /^AstralFaif's Titan SFM (scene|render) /;
const S5_ART_URL =
	/^https:\/\/titan\.tf\/art\/cards\/series5\/[a-z0-9_-]+\.png$/;
const S6_ART_URL = /^https:\/\/titan\.tf\/art\/cards\/series6\/[a-z]+\.png$/;
const S6_NAME = /^Trading Card Series 6: /;
const SERIES_PREFIX = /^Trading Card Series \d: /;
const LATER_SERIES_NAME = /^Trading Card Series [2-6]: /;
const ALL = RELEASED_CARDS.length;

setupInventoryDatabase();

let owner: Owner;
beforeEach(() => {
	owner = currentOwner();
});

describe("trading card series 2 (#350)", () => {
	test("the set is 8 map cards with art, in the series 2 id range", () => {
		const series = CARD_SERIES.find((s) => s.id === 2);
		expect(series?.title).toBe("Series 2: Titan Maps");
		expect(series?.set.ranges).toEqual([[3801, 3808]]);
		expect(SERIES_2_CARDS).toHaveLength(8);
		for (const card of SERIES_2_CARDS) {
			expect(card.legacyId).toBeGreaterThanOrEqual(3801);
			expect(card.legacyId).toBeLessThanOrEqual(3808);
			expect(card.name.startsWith("Trading Card Series 2: ")).toBe(true);
			expect(card.image).toMatch(ART_URL);
		}
		expect(new Set(SERIES_2_CARDS.map((c) => c.legacyId)).size).toBe(8);
		expect(COLLECTION_EVENTS.find((e) => e.key === "cards-2")?.set).toEqual({
			ranges: [[3801, 3808]],
		});
	});

	test("ensure adds the cards once and leaves price and flags alone", async () => {
		expect(await ensureCardSeries()).toBe(ALL);
		expect(await ensureCardSeries()).toBe(0);
		const plaza = await StoreItemModel.findOne({ legacyId: 3801 }).lean();
		expect(plaza?.type).toBe("Trading Card");
		expect(plaza?.quality).toBe("Legendary");
		expect(plaza?.isTradable).toBe(true);
		expect(plaza?.searchName).toBe(
			"LEGENDARY TRADING CARD SERIES 2: ORANGE PLAZA"
		);
		await StoreItemModel.updateOne(
			{ legacyId: 3801 },
			{ isMarketable: false, price: 5 }
		);
		expect(await ensureCardSeries()).toBe(0);
		const kept = await StoreItemModel.findOne({ legacyId: 3801 }).lean();
		expect(kept?.price).toBe(5);
		expect(kept?.isMarketable).toBe(false);
		expect(await StoreItemModel.countDocuments({ type: "Trading Card" })).toBe(
			ALL
		);
	});

	test("ensure brings a renamed or re-graded card back to its definition, once", async () => {
		await ensureCardSeries();
		// a row as the last release left it: old name, rarity, text and art
		await StoreItemModel.updateOne(
			{ legacyId: 3841 },
			{
				description: "old",
				image: "https://titan.tf/art/cards/series4/jun.png",
				name: "Trading Card Series 4: SFM Jun",
				quality: "Rare",
			}
		);
		await StoreItemModel.updateOne({ legacyId: 3821 }, { quality: "Uncommon" });
		const owned = await StoreItemModel.findOne({ legacyId: 3821 }).lean();
		await grantItems(owner, String(owned?._id));
		expect(await ensureCardSeries()).toBe(2);
		expect(await ensureCardSeries()).toBe(0);
		const jun = await StoreItemModel.findOne({ legacyId: 3841 }).lean();
		const [def] = SERIES_5_CARDS;
		expect(jun?.name).toBe("Trading Card Series 5: Jun");
		expect(jun?.quality).toBe("Mythic");
		expect(jun?.description).toBe(def?.description);
		expect(jun?.image).toBe("https://titan.tf/art/cards/series5/jun.png");
		expect(jun?.searchName).toBe("MYTHIC TRADING CARD SERIES 5: JUN");
		// an owned copy reads its rarity from the catalogue row
		const s3 = (await listCardSeries(owner.userId)).find((s) => s.id === 3);
		const mine = s3?.cards.find((c) => c.name.endsWith("Series 3: Jun"));
		expect(mine?.count).toBe(1);
		expect(mine?.quality).toBe("Legendary");
	});

	test("two API instances racing add each card once", async () => {
		const added = await Promise.all([ensureCardSeries(), ensureCardSeries()]);
		expect(added[0] + added[1]).toBe(ALL);
		expect(await StoreItemModel.countDocuments({ type: "Trading Card" })).toBe(
			ALL
		);
	});

	test("the set page, crafting, the book and the card drop see series 2", async () => {
		await ensureCardSeries();
		const sets = await listCardSeries(owner.userId);
		const s2 = sets.find((s) => s.id === 2);
		expect(s2?.total).toBe(8);
		expect(s2?.cards[0]?.fullImage).toBe(
			"https://media.titan.tf/cards/series2/orange_plaza_full.jpg"
		);
		// crafting needs one of each card
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		await expect(craftSet(owner, 2)).rejects.toThrow();
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3801, $lte: 3808 },
		}).lean();
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		expect(
			(await listCardSeries(owner.userId)).find((s) => s.id === 2)?.craftable
		).toBe(true);
		// a card in a present does not count until it is unwrapped (#2425)
		const present = { itemId: cards[0]?._id, userId: owner.userId };
		await InventoryItemModel.updateOne(present, {
			$set: { wrap: { at: new Date(), by: owner.userId } },
		});
		const wrapped = (await listCardSeries(owner.userId)).find(
			(s) => s.id === 2
		);
		expect(wrapped?.owned).toBe(7);
		expect(wrapped?.craftable).toBe(false);
		await expect(craftSet(owner, 2)).rejects.toThrow();
		await InventoryItemModel.updateOne(present, { $unset: { wrap: 1 } });
		const book = await collectionBook(owner.userId, "book", true);
		expect(book.sections.some((s) => s.title === "Series 2: Titan Maps")).toBe(
			true
		);
		const rewards = await craftSet(owner, 2);
		expect(rewards).toHaveLength(10);
		expect(
			await InventoryItemModel.countDocuments({
				itemId: { $in: cards.map((c) => c._id) },
			})
		).toBe(0);
		// the play-time card roll can give a later series card
		const session = await mongoose.startSession();
		const rolled = await rollTradingCard({ session });
		await session.endSession();
		expect(rolled?.name).toMatch(LATER_SERIES_NAME);
	});
});

describe("trading card series 3: the legends (#903)", () => {
	test("the set is 7 legend cards with art, every one Legendary", () => {
		const series = CARD_SERIES.find((s) => s.id === 3);
		expect(series?.title).toBe("Series 3: The Legends");
		expect(series?.set.ranges).toEqual([[3821, 3827]]);
		expect(SERIES_3_CARDS).toHaveLength(7);
		expect(SERIES_3_CARDS.map((c) => c.legacyId)).toEqual([
			3821, 3822, 3823, 3824, 3825, 3826, 3827,
		]);
		for (const card of SERIES_3_CARDS) {
			expect(card.name.startsWith("Trading Card Series 3: ")).toBe(true);
			expect(card.image).toMatch(S3_ART_URL);
		}
		expect(SERIES_3_CARDS.every((c) => c.quality === "Legendary")).toBe(true);
		expect(new Set(RELEASED_CARDS.map((c) => c.legacyId)).size).toBe(ALL);
		expect(COLLECTION_EVENTS.find((e) => e.key === "cards-3")?.set).toEqual({
			ranges: [[3821, 3827]],
		});
	});

	test("the set page and the book list series 3 with its full art", async () => {
		await ensureCardSeries();
		const s3 = (await listCardSeries(owner.userId)).find((s) => s.id === 3);
		expect(s3?.total).toBe(7);
		expect(s3?.cards[0]?.fullImage).toBe(
			"https://titan.tf/art/cards/series3/jun_full.jpg"
		);
		const book = await collectionBook(owner.userId, "book", true);
		expect(book.sections.some((s) => s.title === "Series 3: The Legends")).toBe(
			true
		);
	});

	test("a legend's card drop is that legend's own card", async () => {
		await ensureCardSeries();
		const slots = [1, 2, 3, 4, 5, 6, 7];
		const cards = await Promise.all(
			slots.map((slot) =>
				StoreItemModel.findOne(
					ownCardFilter({ kind: "card", slot, tier: 1 }) ?? {}
				).lean()
			)
		);
		expect(cards.map((c) => c?.legacyId)).toEqual(slots.map(series3CardId));
		expect(ownCardFilter({ kind: "card", tier: 1 })).toBeNull();
		expect(ownCardFilter({ kind: "item", slot: 3, tier: 1 })).toBeNull();
		// rolls tag card drops with the legend, and only card drops
		let n = 0;
		const rng = () => {
			n = (n * 9301 + 49_297) % 233_280;
			return n / 233_280;
		};
		for (let i = 0; i < 500; i += 1) {
			const top = { damage: 0, finalBlow: false, luck: 1, rank: 1 };
			for (const drop of [...rollDefeat(5, top, rng), ...rollLife(5, 1, rng)]) {
				expect(drop.slot).toBe(drop.kind === "card" ? 5 : undefined);
			}
		}
	});
});

describe("trading card series 4: titan ex (#1053)", () => {
	test("the set is AstralFaif's 63 SFM scenes, Rare to Legendary, credited", () => {
		const series = CARD_SERIES.find((s) => s.id === 4);
		expect(series?.title).toBe("Series 4: Titan EX");
		expect(series?.set.ranges).toEqual(
			SERIES_4_RANGES.map(([lo, hi]) => [lo, hi])
		);
		const ids = [
			...Array.from({ length: 28 }, (_, i) => 3873 + i),
			...Array.from({ length: 35 }, (_, i) => 3955 + i),
		];
		expect(SERIES_4_CARDS.map((c) => c.legacyId)).toEqual(ids);
		for (const card of SERIES_4_CARDS) {
			expect(card.name.startsWith("Trading Card Series 4: ")).toBe(true);
			expect(card.image).toMatch(S4_ART_URL);
			expect(card.description).toMatch(S4_DESCRIPTION);
			expect(card.description).toEndWith("SFM art by AstralFaif.");
		}
		expect(new Set(SERIES_4_CARDS.map((c) => c.image)).size).toBe(63);
		expect(
			SERIES_4_CARDS.filter((c) =>
				c.description.includes("Main Menu Backgrounds mod")
			)
		).toHaveLength(4);
		expect(
			SERIES_4_CARDS.filter((c) => c.description.includes("This is Titan"))
		).toHaveLength(9);
		const count = (q: string) =>
			SERIES_4_CARDS.filter((c) => c.quality === q).length;
		expect([count("Rare"), count("Epic"), count("Legendary")]).toEqual([
			50, 12, 1,
		]);
		expect(SERIES_4_CARDS.find((c) => c.legacyId === 3885)?.quality).toBe(
			"Legendary"
		);
		expect(new Set(RELEASED_CARDS.map((c) => c.legacyId)).size).toBe(ALL);
		expect(COLLECTION_EVENTS.find((e) => e.key === "cards-4")).toMatchObject({
			set: {
				ranges: [
					[3873, 3900],
					[3955, 3989],
				],
			},
			subtitle: "Trading Cards · SFM art by AstralFaif",
			title: "Series 4: Titan EX",
		});
	});

	test("the set page and the book list series 4 with its full art", async () => {
		await ensureCardSeries();
		const s4 = (await listCardSeries(owner.userId)).find((s) => s.id === 4);
		expect(s4?.title).toBe("Series 4: Titan EX");
		expect(s4?.total).toBe(63);
		expect(
			s4?.cards.find((c) => c.name.endsWith("Series 4: Titan HQ"))?.fullImage
		).toBe("https://titan.tf/art/cards/series4/titan-hq_full.jpg?v=2");
		expect(s4?.cards.every((c) => c.base === null)).toBe(true);
		const book = await collectionBook(owner.userId, "book", true);
		expect(
			book.sections.find((s) => s.title === "Series 4: Titan EX")
		).toMatchObject({
			subtitle: "Trading Cards · SFM art by AstralFaif",
			total: 63,
		});
	});
});

describe("trading card series 5: return of the legends, SFM editions (#904)", () => {
	test("the set is an SFM edition of every map and legend card, a tier rarer", () => {
		const series = CARD_SERIES.find((s) => s.id === 5);
		expect(series?.title).toBe("Series 5: Return of the Legends");
		expect(series?.set.ranges).toEqual([[3841, 3855]]);
		expect(SERIES_5_CARDS.map((c) => c.legacyId)).toEqual(
			Array.from({ length: 15 }, (_, i) => 3841 + i)
		);
		const byId = new Map(RELEASED_CARDS.map((c) => [c.legacyId, c]));
		const bases = [...SERIES_3_CARDS, ...SERIES_2_CARDS];
		const up: Record<string, string> = {
			Common: "Uncommon",
			Epic: "Legendary",
			Legendary: "Mythic",
			Rare: "Epic",
			Uncommon: "Rare",
		};
		for (const [i, card] of SERIES_5_CARDS.entries()) {
			const base = byId.get(SFM_BASE.get(card.legacyId) ?? 0);
			expect(base).toBe(bases[i]);
			expect(card.name).toBe(
				`Trading Card Series 5: ${base?.name.replace(SERIES_PREFIX, "")}`
			);
			expect(card.image).toMatch(S5_ART_URL);
			expect(card.description).toContain(
				`Based on ${base?.name.replace("Trading Card ", "")}.`
			);
			// no "SFM edition" text anywhere on Series 5 (#1222)
			expect(`${card.name} ${card.description}`).not.toContain("SFM");
			expect<string>(card.quality).toBe(up[base?.quality ?? ""] ?? "");
		}
		// the Legendary legends' SFM editions are Mythic
		expect(
			SERIES_5_CARDS.slice(0, 7).every((c) => c.quality === "Mythic")
		).toBe(true);
		expect(series5LegendCardId(1)).toBe(3841);
		expect(series5LegendCardId(7)).toBe(3847);
		expect(COLLECTION_EVENTS.find((e) => e.key === "cards-5")).toMatchObject({
			set: { ranges: [[3841, 3855]] },
			title: "Series 5: Return of the Legends",
		});
	});

	test("the set page links each SFM card to its base card", async () => {
		await ensureCardSeries();
		const sets = await listCardSeries(owner.userId);
		const s5 = sets.find((s) => s.id === 5);
		expect(s5?.total).toBe(15);
		const jun = s5?.cards.find((c) => c.name.endsWith("Series 5: Jun"));
		expect(jun?.fullImage).toBe(
			"https://titan.tf/art/cards/series5/jun_full.jpg"
		);
		const base = await StoreItemModel.findOne({ legacyId: 3821 }).lean();
		expect(jun?.base).toEqual({
			fullImage: "https://titan.tf/art/cards/series3/jun_full.jpg",
			itemId: String(base?._id),
			name: "Series 3: Jun",
		});
		const plaza = s5?.cards.find((c) => c.name.endsWith(": Orange Plaza"));
		expect(plaza?.base?.name).toBe("Series 2: Orange Plaza");
		expect(
			sets.find((s) => s.id === 3)?.cards.every((c) => c.base === null)
		).toBe(true);
		const book = await collectionBook(owner.userId, "book", true);
		expect(
			book.sections.some((s) => s.title === "Series 5: Return of the Legends")
		).toBe(true);
	});

	test("a legend's card drop is its SFM edition one time in ten", async () => {
		await ensureCardSeries();
		const drop = { kind: "card" as const, slot: 3, tier: 1 };
		expect(ownCardFilter(drop, 0.05)?.legacyId).toBe(3843);
		expect(ownCardFilter(drop, 0.1)?.legacyId).toBe(3823);
		const legacyOf = async (draw: number) => {
			const got = await resolveDrop(drop, () => draw, null);
			return (await StoreItemModel.findById(got.itemId).lean())?.legacyId;
		};
		expect(await legacyOf(0.05)).toBe(3843);
		expect(await legacyOf(0.5)).toBe(3823);
		// one draw per drop, so stored seeds replay the same drops
		let draws = 0;
		await resolveDrop(
			drop,
			() => {
				draws += 1;
				return 0.05;
			},
			null
		);
		expect(draws).toBe(1);
		// without the SFM card in the catalogue it is the base card
		await StoreItemModel.deleteOne({ legacyId: 3843 });
		expect(await legacyOf(0.05)).toBe(3823);
	});
});

describe("trading card series 6: machine attacks (#247)", () => {
	test("the set is 12 Machine Attacks cards with art, Common to Legendary", () => {
		const series = CARD_SERIES.find((s) => s.id === 6);
		expect(series?.title).toBe("Series 6: Machine Attacks");
		expect(series?.set.ranges).toEqual([[...SERIES_6_RANGE]]);
		expect(SERIES_6_RANGE).toEqual([3861, 3872]);
		expect(SERIES_6_CARDS.map((c) => c.legacyId)).toEqual([
			3861, 3862, 3863, 3864, 3865, 3866, 3867, 3868, 3869, 3870, 3871, 3872,
		]);
		for (const card of SERIES_6_CARDS) {
			expect(card.name.startsWith("Trading Card Series 6: ")).toBe(true);
			expect(card.image).toMatch(S6_ART_URL);
			expect(card.description).toContain("MvM servers");
		}
		const count = (q: string) =>
			SERIES_6_CARDS.filter((c) => c.quality === q).length;
		expect(
			["Common", "Uncommon", "Rare", "Epic", "Legendary"].map(count)
		).toEqual([3, 3, 3, 2, 1]);
		expect(SERIES_6_CARDS.at(-1)?.name).toBe(
			"Trading Card Series 6: Gray Mann"
		);
		expect(SERIES_6_CARDS.at(-1)?.quality).toBe("Legendary");
		expect(new Set(RELEASED_CARDS.map((c) => c.legacyId)).size).toBe(ALL);
		expect(COLLECTION_EVENTS.find((e) => e.key === "cards-6")).toMatchObject({
			set: { ranges: [[3861, 3872]] },
			title: "Series 6: Machine Attacks",
		});
	});

	test("the set page, the book, crafting and the set roll see series 6", async () => {
		await ensureCardSeries();
		const s6 = (await listCardSeries(owner.userId)).find((s) => s.id === 6);
		expect(s6?.title).toBe("Series 6: Machine Attacks");
		expect(s6?.total).toBe(12);
		expect(s6?.cards[0]?.fullImage).toBe(
			"https://titan.tf/art/cards/series6/cymanic_full.jpg"
		);
		const book = await collectionBook(owner.userId, "book", true);
		expect(
			book.sections.some((s) => s.title === "Series 6: Machine Attacks")
		).toBe(true);
		// 12 cards craft into a bigger crate than 9 do (#2038)
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		await expect(craftSet(owner, 6)).rejects.toThrow();
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3861, $lte: 3872 },
		}).lean();
		expect(cards).toHaveLength(12);
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		expect(
			(await listCardSeries(owner.userId)).find((s) => s.id === 6)?.craftable
		).toBe(true);
		expect(await craftSet(owner, 6)).toHaveLength(12);
		// the set roll the MvM timer uses only gives series 6
		const session = await mongoose.startSession();
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one session, one roll at a time
			const card = await rollTradingCard({ session }, SERIES_6_RANGE);
			expect(card?.name).toMatch(S6_NAME);
		}
		await session.endSession();
	});
});
