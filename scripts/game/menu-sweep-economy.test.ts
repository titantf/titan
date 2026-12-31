// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// The menu sweep of the casino, bounty, farm, hire and shop plugins (#2029): a
// button does what it says, and what costs something still asks first. Source
// pins: there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

/** A top-level function, from its name to the closing brace in column 0. */
function fn(source: string, name: string): string {
	const m = new RegExp(
		`^[a-zA-Z ]*\\b${name}\\([^;]*?\\)\\n\\{[\\s\\S]*?^\\}`,
		"mu"
	).exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	return m[0];
}

describe("bounty", () => {
	const place = read("titan-bounty/place.sp");

	test("after the target comes a list of amounts, the last one on top", () => {
		expect(fn(place, "Place_TargetHandler")).toContain(
			"Place_ShowAmounts(client);"
		);
		expect(fn(place, "Place_ShowAmounts")).toContain('" (last time)"');
	});

	test("an amount typed before the target is kept", () => {
		expect(place).toContain("Place_ShowTargets(client, cents);");
	});

	test("credits go only after a yes and the 18+ gate", () => {
		expect(place.split("Place_Send(client);").length - 1).toBe(1);
		expect(fn(place, "Place_ConfirmHandler")).toMatch(
			/TitanArcade_CanPlay\(client\)\)\s*\{\s*Place_Send\(client\);/u
		);
	});
});

describe("casino", () => {
	const stakes = read("titan-casino/stakes.sp");
	const menu = read("titan-casino/menu.sp");
	const challenge = read("titan-casino/duels_challenge.sp");

	test("!jackpot without a number asks how much, then once more", () => {
		const jackpot = read("titan-casino/jackpot_command.sp");
		expect(fn(jackpot, "Jackpot_Command")).toContain(
			"Stakes_Show(client, Stake_Jackpot);"
		);
		expect(fn(stakes, "Stakes_JackpotHandler")).toMatch(
			/TitanArcade_CanPlay\(client\)\)\s*\{[^}]*Jackpot_Command\(client, amount\);/u
		);
	});

	test("compete opens the stake menu, and the 18+ gate stays", () => {
		const entry = read("titan-casino/duels_entry.sp");
		expect(entry).toContain("Stakes_Show(client, Stake_Coinflip);");
		expect(entry).toContain("Stakes_Show(client, Stake_Rps);");
		expect(fn(stakes, "Stakes_Handler")).toMatch(
			/TitanArcade_CanPlay\(client\)\)\s*\{\s*Duels_StartBet\(/u
		);
	});

	test("one press on a game opens it; the texts have their own row", () => {
		const hub = fn(menu, "Menu_HubHandler");
		expect(hub).toContain("Menu_Play(client);");
		expect(hub).not.toContain("Menu_ShowExplanation(");
		expect(menu).toContain('menu.AddItem("help", "How it works");');
	});

	test("Back in a duel setup goes one step back", () => {
		expect(challenge).toContain(
			"Duels_ShowSelectPlayer(client); // one step back"
		);
		expect(challenge).toContain(
			"Stakes_Show(client, Stakes_OfDuel(g_DuelSetup[client].game));"
		);
	});

	test("a finished climb offers another one behind the 18+ gate", () => {
		const panel = read("titan-casino/towers_panel.sp");
		expect(fn(panel, "Towers_EndHandler")).toMatch(
			/TitanArcade_CanPlay\(client\)\)\s*\{\s*Towers_Command\(client\);/u
		);
	});

	test("a new duel replaces the open one and goes on", () => {
		const start = fn(challenge, "Duels_StartBet");
		expect(start.indexOf("Duels_EmitCancel(")).toBeGreaterThan(-1);
		expect(start.indexOf("Duels_ShowSelectPlayer(client);")).toBeGreaterThan(
			start.indexOf("Duels_EmitCancel(")
		);
	});

	test("the rules are text, not keys that do nothing", () => {
		expect(menu).toContain('panel.DrawText("Winners: 1");');
		expect(menu).not.toContain('panel.DrawItem("Winners: 1");');
	});
});

describe("farm", () => {
	const actions = read("titan-farm/actions.sp");

	test("Harvest takes every ripe crop and stops at a late answer", () => {
		const result = fn(actions, "Actions_OnResult");
		expect(result).toContain("!Actions_Harvest(client)");
		expect(result.indexOf("if (late)")).toBeLessThan(
			result.indexOf("!Actions_Harvest(client)")
		);
	});

	test("the seed list stays open while a bed and a seed are left", () => {
		expect(actions).toContain("Menu_ShowNextSeed(client);");
		expect(fn(read("titan-farm/menu.sp"), "Menu_ShowNextSeed")).toContain(
			"Menu_HasSeed(client)"
		);
	});
});

describe("hire", () => {
	const menu = read("titan-hire/menu.sp");
	const actions = read("titan-hire/actions.sp");

	test("the last offer goes up again in one press", () => {
		expect(fn(menu, "Menu_HomeHandler")).toMatch(
			/"again"\)\)\s*\{[^}]*Actions_Offer\(client\);/u
		);
		expect(fn(actions, "Actions_Offer")).toContain(
			"Menu_RememberOffer(client);"
		);
	});

	test("the market comes back after a quick answer, never over a menu", () => {
		expect(fn(actions, "Actions_Reopen")).toContain(
			"GetClientMenu(client) == MenuSource_None"
		);
		expect(fn(actions, "Actions_OnAsk")).toContain("Actions_Reopen(client);");
		expect(fn(actions, "Actions_OnJob")).toContain("Actions_Reopen(client);");
	});

	test("the answer names what was sent, not what the menus show since (#5006)", () => {
		expect(fn(actions, "Actions_Emit")).toContain(
			"s_Sent[client] = g_Choice[client];"
		);
		expect(fn(actions, "Actions_OnOffer")).toContain("s_Sent[client].price");
		expect(fn(actions, "Actions_OnAsk")).toContain("s_Sent[client].name");
		for (const name of ["Actions_OnOffer", "Actions_OnAsk"]) {
			expect(fn(actions, name)).not.toContain("g_Choice[");
		}
	});

	test("an offer with one fixed time goes straight to the confirm", () => {
		expect(fn(menu, "Menu_ShowOffer")).toMatch(
			/minMinutes == g_Choice\[client\]\.maxMinutes\)\s*\{[^}]*Menu_ShowConfirm\(client\);/u
		);
	});
});

describe("consumables", () => {
	test("Reanimator with nobody else to pick is used on you", () => {
		expect(
			fn(read("titan-consumables/reanimate.sp"), "Reanimate_ChooseTarget")
		).toMatch(
			/ItemCount == 1 && [\s\S]*Slots_Emit\(client, slot, GetClientUserId\(client\)\);/u
		);
	});

	test("the slots open again with the fail chance", () => {
		expect(
			fn(read("titan-consumables/failchance.sp"), "FailChance_Shown")
		).toContain("SlotsMenu_Show(client);");
	});

	test("!c with nothing equipped opens the loadout", () => {
		expect(
			fn(read("titan-consumables/slots_menu.sp"), "SlotsMenu_Show")
		).toContain('FakeClientCommandEx(client, "sm_loadout");');
	});
});

describe("rebirth, battle pass and shop", () => {
	test("the rebirth row opens its page", () => {
		expect(
			fn(read("titan-economy/rebirth.sp"), "Rebirth_InfoHandler")
		).toContain('Titan_ShowSite(client, "Rebirth", url);');
	});

	test("!battlepass opens by itself once the progress is there", () => {
		expect(
			fn(read("titan-battlepass/menu.sp"), "Command_BattlePass")
		).toContain("Titan_LoadingUntil(client, Menu_IsLoaded, Menu_OpenLoaded");
	});

	test("the inventory comes back after a shelf expander", () => {
		const reveal = read("titan-store/reveal.sp");
		expect(reveal).toMatch(
			/StrEqual\(kind, "expander"\)\)\s*\{[^}]*sm_inventory/u
		);
		expect(reveal).not.toContain('"Success."');
	});
});

describe("shop", () => {
	const purchase = read("titan-store/purchase.sp");
	const bought = read("titan-store/bought.sp");

	test("Search takes the next chat line, and stops with its menu", () => {
		const search = read("titan-store/menus_search.sp");
		expect(fn(read("titan-store/menus.sp"), "Menus_MainHandler")).toContain(
			"Menus_SearchAsk(client);"
		);
		expect(fn(search, "Menus_SearchAsk")).toContain(
			"TitanChat_CaptureInput(client, Menus_OnSearchTyped"
		);
		expect(fn(search, "Menus_SearchStop")).toContain(
			"TitanChat_CancelCapture(client);"
		);
		expect(fn(search, "Menus_OnSearchTyped")).toContain(
			"Menus_Search(client, line);"
		);
	});

	test("a refused purchase keeps the item open, never after a late answer", () => {
		expect(fn(purchase, "Purchase_KeepItem")).toMatch(
			/if \(!late\)\s*\{\s*Inspect_Show\(client, g_sSelected\[client\], g_bItemFromCart\[client\]\);/u
		);
		const start = fn(purchase, "Purchase_Start");
		expect(start.split("Purchase_KeepItem(client, false);").length - 1).toBe(4);
		expect(start).not.toContain("Menus_Back(client);");
	});

	test("what was bought opens only after a press", () => {
		expect(fn(purchase, "Purchase_Done")).toContain("Bought_Offer(client,");
		expect(fn(bought, "Bought_Offer")).not.toContain("Bought_Open(");
		expect(fn(bought, "Bought_Handler")).toContain(
			'!StrEqual(info, "open") || !Bought_Open(client)'
		);
		expect(fn(bought, "Bought_Offer")).toContain(
			"!Bought_CanOpenChest(client, name)"
		);
	});

	test("a chest from the shop is not logged as one from a level-up", () => {
		expect(fn(bought, "Bought_Open")).toContain(
			"TitanItems_OpenOfferedChest(client, s_Bought[client].name, false)"
		);
	});

	test("after the equip question the shop is back on its page", () => {
		expect(fn(purchase, "Purchase_EquipHandler")).toMatch(
			/Purchase_Equip\(client, inventoryId\);\s*\}\s*Menus_Back\(client\);/u
		);
	});
});
