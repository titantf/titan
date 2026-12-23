// Released shop items (#928 Encore Ticket): the ensure job lists an item only
// once the game contract knows its function, adds it once, and leaves staff
// edits alone. The listing is a normal shop consumable. The MvM-only items
// (#1074, #295) match the shop's "MvM only" list. Batch 4 (#271, #1340) adds
// Change Class, Random Teleport, the server-wide RTD items and Giant Yourself;
// the Grand Finale (#1382) joins the RTD items.
import { describe, expect, test } from "bun:test";

import { isMvmOnlyItem, MVM_ONLY_ITEMS } from "@hype/contracts/item-modes";
import { StoreItemModel } from "@hype/db";
import {
	SERVER_SIDE_CONSUMABLES,
	TOUR_TICKET_BONUS,
} from "@hype/game-contract";
import { shopCatalogFilter } from "../commerce/items";
import { RELEASED_CARDS } from "./card-series";
import { BIG_CASH_PACKS } from "./cash-packs";
import { setupInventoryDatabase } from "./inventory.fixtures";
import {
	CHANGE_CLASS,
	CHAT_MEGAPHONE_ID,
	CONTRACT_BOOSTER_ID,
	DEFLATOR_ID,
	DUD_NUKE_ID,
	deliverableItems,
	ENCORE_TICKET,
	ENCORE_TICKET_ID,
	ensureReleasedItems,
	GIANT_YOURSELF,
	GIFTAPULT,
	GIFTAPULT_ID,
	GOLDEN_KEY_ID,
	HORSEMANN_EGG,
	HORSEMANN_EGG_ID,
	HOT_POTATO_ID,
	LEGEND_EGG_FIRST_ID,
	LEGEND_EGG_ITEMS,
	MAP_BALLOT_ID,
	MEDAL_SHOWER_ID,
	MVM_CASH_PACK,
	MVM_CASH_PACK_ID,
	MVM_TOUR_TICKET,
	MVM_TOUR_TICKET_ID,
	PARTY_PACK_ID,
	PARTY_POPPER_ID,
	PINATA_ID,
	RANDOM_TELEPORT,
	RELEASED_ITEMS,
	WEATHER_MACHINE_ID,
} from "./released-items";
import {
	CHAOS_RTD,
	GRAND_FINALE,
	NECRO_SMASH_ALL,
	SAME_RTD,
} from "./rtd-items";

setupInventoryDatabase();

describe("released items (#928, #930, #935, #1074, #295, #1075, #271, #1340, #1382)", () => {
	test("each item is a priced consumable with its own legacy id", () => {
		const ids = RELEASED_ITEMS.map((i) => i.legacyId);
		expect(new Set(ids).size).toBe(ids.length);
		const cards = new Set(RELEASED_CARDS.map((c) => c.legacyId));
		for (const item of RELEASED_ITEMS) {
			expect(cards.has(item.legacyId)).toBe(false);
			expect(item.type).toBe("Consumable");
			expect(item.price).toBeGreaterThan(0);
			expect(item.function.startsWith("Item_")).toBe(true);
			expect(item.image.startsWith("art/items/")).toBe(true);
		}
		expect(ENCORE_TICKET.legacyId).toBe(ENCORE_TICKET_ID);
		expect(ENCORE_TICKET.price).toBe(2999);
		expect(ENCORE_TICKET.description).toContain("takes over");
		expect(RELEASED_ITEMS.map((i) => i.function)).toEqual([
			"Item_EncoreTicket",
			"Item_MapBallot",
			"Item_HorsemannEgg",
			"Item_GoldenKey",
			"Item_PartyPopper",
			"Item_Deflator",
			"Item_DudNuke",
			"Item_WeatherMachine",
			"Item_PartyPack",
			"Item_ContractBooster",
			"Item_MedalShower",
			"Item_Pinata",
			"Item_ChatMegaphone",
			"Item_HotPotato",
			"Item_MvMCashPack",
			"Item_MvMTourTicket",
			"Item_LegendEgg1",
			"Item_LegendEgg2",
			"Item_LegendEgg3",
			"Item_LegendEgg4",
			"Item_LegendEgg5",
			"Item_LegendEgg6",
			"Item_LegendEgg7",
			"Item_ChangeClass",
			"Item_RandomTeleport",
			"Item_ChaosRTD",
			"Item_SameRTD",
			"Item_NecroSmashAll",
			"Item_GiantYourself",
			"Item_GrandFinale",
			"Item_Giftapult",
			"Item_MvMCashPackLarge",
			"Item_MvMCashPackHuge",
			"Item_MvMCashPackJackpot",
		]);
		expect(
			RELEASED_ITEMS.slice(5).map((i) => [i.legacyId, i.quality, i.price])
		).toEqual([
			[DEFLATOR_ID, "Rare", 3999],
			[DUD_NUKE_ID, "Epic", 9999],
			[WEATHER_MACHINE_ID, "Uncommon", 2999],
			[PARTY_PACK_ID, "Epic", 7999],
			[CONTRACT_BOOSTER_ID, "Rare", 3999],
			[MEDAL_SHOWER_ID, "Rare", 3999],
			[PINATA_ID, "Epic", 7999],
			[CHAT_MEGAPHONE_ID, "Uncommon", 2999],
			[HOT_POTATO_ID, "Rare", 3999],
			[MVM_CASH_PACK_ID, "Uncommon", 2999],
			[MVM_TOUR_TICKET_ID, "Rare", 3999],
			[4010, "Exotic", 666_600],
			[4011, "Exotic", 666_600],
			[4012, "Exotic", 666_600],
			[4013, "Exotic", 666_600],
			[4014, "Exotic", 666_600],
			[4015, "Exotic", 666_600],
			[4016, "Exotic", 666_600],
			[4006, "Rare", 3999],
			[4007, "Uncommon", 2999],
			[4008, "Corrupted", 9_999_900],
			[4017, "Corrupted", 9_999_900],
			[4018, "Corrupted", 9_999_900],
			[4019, "Epic", 7999],
			[4020, "Corrupted", 9_999_900],
			[GIFTAPULT_ID, "Rare", 3999],
			[4021, "Rare", 6999],
			[4022, "Epic", 14_999],
			[4023, "Legendary", 34_999],
		]);
		expect(RELEASED_ITEMS.slice(5).map((i) => i.legacyId)).toEqual([
			3995, 3996, 3997, 3998, 3999, 4000, 4001, 4002, 4003, 4004, 4005, 4010,
			4011, 4012, 4013, 4014, 4015, 4016, 4006, 4007, 4008, 4017, 4018, 4019,
			4020, 4009, 4021, 4022, 4023,
		]);
	});

	test("the #930 and #935 batches are on sale once the game contract knows them", () => {
		expect(deliverableItems().map((i) => i.legacyId)).toEqual([
			ENCORE_TICKET_ID,
			MAP_BALLOT_ID,
			HORSEMANN_EGG_ID,
			GOLDEN_KEY_ID,
			PARTY_POPPER_ID,
			DEFLATOR_ID,
			DUD_NUKE_ID,
			WEATHER_MACHINE_ID,
			PARTY_PACK_ID,
			CONTRACT_BOOSTER_ID,
			MEDAL_SHOWER_ID,
			PINATA_ID,
			CHAT_MEGAPHONE_ID,
			HOT_POTATO_ID,
			MVM_CASH_PACK_ID,
			MVM_TOUR_TICKET_ID,
			...LEGEND_EGG_ITEMS.map((i) => i.legacyId),
			4006,
			4007,
			4008,
			4017,
			4018,
			4019,
			4020,
			GIFTAPULT_ID,
			4021,
			4022,
			4023,
		]);
	});

	test("the API-side items of batch 2 are server-side consumables", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		expect(serverSide).toContain("Item_PartyPack");
		expect(serverSide).toContain("Item_ContractBooster");
		for (const fn of ["Item_Deflator", "Item_DudNuke", "Item_WeatherMachine"]) {
			expect(serverSide).not.toContain(fn);
		}
	});

	test("the #935 items are in-game effects, never server-side consumables", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		for (const item of RELEASED_ITEMS.slice(10, 14)) {
			expect(serverSide).not.toContain(item.function);
		}
		expect(RELEASED_ITEMS.slice(10, 14).map((i) => i.name)).toEqual([
			"Medal Shower",
			"Piñata",
			"Chat Megaphone",
			"Hot Potato",
		]);
	});

	test("the MvM items: only the Tour Ticket is server-side, all marked MvM only", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		// The Cash Pack's credits are given in game, so it stays refundable.
		expect(serverSide).not.toContain(MVM_CASH_PACK.function);
		expect(serverSide).toContain(MVM_TOUR_TICKET.function);
		const pair = (i: { function: string; legacyId: number }) => [
			i.function,
			i.legacyId,
		];
		expect(MVM_ONLY_ITEMS.map(pair)).toEqual(
			[MVM_CASH_PACK, MVM_TOUR_TICKET, ...BIG_CASH_PACKS].map(pair)
		);
		for (const item of RELEASED_ITEMS) {
			const mvm = item.function.startsWith("Item_MvM");
			expect(isMvmOnlyItem(item)).toBe(mvm);
			expect(item.description.startsWith("MvM only.")).toBe(mvm);
		}
		expect(MVM_TOUR_TICKET.description).toContain(
			`a ${TOUR_TICKET_BONUS.tier} Chest`
		);
	});

	test("the Legend Eggs (#1075) hatch legends I-VII in game, priced with the Horsemann Egg", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		expect(RELEASED_ITEMS.slice(16, 23)).toEqual(LEGEND_EGG_ITEMS);
		expect(LEGEND_EGG_ITEMS.map((i) => i.name)).toEqual([
			"Legend Egg I",
			"Legend Egg II",
			"Legend Egg III",
			"Legend Egg IV",
			"Legend Egg V",
			"Legend Egg VI",
			"Legend Egg VII",
		]);
		for (const [i, egg] of LEGEND_EGG_ITEMS.entries()) {
			expect(egg.function).toBe(`Item_LegendEgg${i + 1}`);
			expect(egg.legacyId).toBe(LEGEND_EGG_FIRST_ID + i);
			expect(egg.image).toBe(`art/items/legend-egg-${i + 1}.webp`);
			expect(egg.price).toBe(HORSEMANN_EGG.price);
			expect(egg.quality).toBe(HORSEMANN_EGG.quality);
			expect(egg.description).toContain("refused and not spent");
			expect(serverSide).not.toContain(egg.function);
		}
	});

	test("batch 4 (#271, #1340): in-game effects, the RTD items priced with the Nuke", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		const batch = [
			CHANGE_CLASS,
			RANDOM_TELEPORT,
			CHAOS_RTD,
			SAME_RTD,
			NECRO_SMASH_ALL,
			GIANT_YOURSELF,
		];
		expect(RELEASED_ITEMS.slice(23, 29)).toEqual(batch);
		expect(batch.map((i) => i.name)).toEqual([
			"Change Class",
			"Random Teleport",
			"Chaos RTD",
			"Same RTD",
			"Necro Smash Everyone",
			"Giant Yourself",
		]);
		for (const item of batch) {
			expect(serverSide).not.toContain(item.function);
		}
		for (const item of [CHAOS_RTD, SAME_RTD, NECRO_SMASH_ALL]) {
			expect(item.price).toBe(9_999_900);
			expect(item.quality).toBe("Corrupted");
			expect(item.description).toContain("30 minute wait on that server");
			expect(item.description).toContain("refused and not spent");
		}
	});

	test("the Grand Finale (#1382) is an in-game effect, priced with the Nuke", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		expect(serverSide).not.toContain(GRAND_FINALE.function);
		expect(GRAND_FINALE.price).toBe(CHAOS_RTD.price);
		expect(GRAND_FINALE.quality).toBe(CHAOS_RTD.quality);
		expect(GRAND_FINALE.image).toBe("art/items/grand-finale.webp");
		expect(GRAND_FINALE.description).toContain("Once per map");
		expect(GRAND_FINALE.description).toContain("refused and not spent");
	});

	test("the Giftapult (#276) is a server-side gift, priced with the Medal Shower", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		expect(serverSide).toContain(GIFTAPULT.function);
		expect(RELEASED_ITEMS[30]).toBe(GIFTAPULT);
		expect(GIFTAPULT.image).toBe("art/items/giftapult.webp");
		expect(GIFTAPULT.description).toContain("Refused and not spent");
		expect(RELEASED_ITEMS.filter((i) => i.legacyId === GIFTAPULT_ID)).toEqual([
			GIFTAPULT,
		]);
	});

	test("an item waits until the game contract knows its function", async () => {
		expect(deliverableItems(RELEASED_ITEMS, [])).toEqual([]);
		expect(
			await ensureReleasedItems(deliverableItems(RELEASED_ITEMS, []))
		).toBe(0);
		expect(
			await StoreItemModel.countDocuments({ legacyId: ENCORE_TICKET_ID })
		).toBe(0);
		expect(
			deliverableItems(RELEASED_ITEMS, ["Item_EncoreTicket"]).map((i) => i.name)
		).toEqual(["Encore Ticket"]);
	});

	test("ensure adds the item once, as a shop consumable, and keeps staff edits", async () => {
		const ready = deliverableItems(RELEASED_ITEMS, ["Item_EncoreTicket"]);
		expect(await ensureReleasedItems(ready)).toBe(1);
		expect(await ensureReleasedItems(ready)).toBe(0);
		const row = await StoreItemModel.findOne({
			legacyId: ENCORE_TICKET_ID,
		}).lean();
		expect(row?.type).toBe("Consumable");
		expect(row?.function).toBe("Item_EncoreTicket");
		expect(row?.quality).toBe("Rare");
		expect(row?.price).toBe(2999);
		expect(row?.searchName).toBe("RARE ENCORE TICKET");
		expect(
			await StoreItemModel.countDocuments({
				...shopCatalogFilter,
				legacyId: ENCORE_TICKET_ID,
			})
		).toBe(1);
		await StoreItemModel.updateOne(
			{ legacyId: ENCORE_TICKET_ID },
			{ price: 1999 }
		);
		expect(await ensureReleasedItems(ready)).toBe(0);
		const edited = await StoreItemModel.findOne({
			legacyId: ENCORE_TICKET_ID,
		}).lean();
		expect(edited?.price).toBe(1999);
	});
});
