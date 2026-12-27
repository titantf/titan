// Hold-[RELOAD] looting (titan-supply/looting.sp, #1098): fragments, item drops,
// supply chests, faucets, oddities, trash bags and boxes share one timer, Timer_Looting. It only
// counts down while it is the player's g_hLootTimer, so every timer it starts
// must be stored there, or no loot ever finishes. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const LOOTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting/titan-supply/looting.sp"
);
const looting = readFileSync(LOOTING, "utf8").replaceAll("\r\n", "\n");

const STARTS = /^[^\n]*CreateTimer\([^;]*Timer_Looting[^;]*;/gm;
const STORED = /^\s*g_hLootTimer\[client\] = CreateTimer\(/;
const GUARD = /timer != g_hLootTimer\[client\]/;

const KINDS = [
	{
		collect: "Fragments_Collect",
		kind: "LOOT_FRAGMENT",
		name: "FloorLoot_SupplyDrop_Fragment",
	},
	{
		collect: "ItemDrop_Collect",
		kind: "LOOT_ITEMDROP",
		name: "FloorLoot_ItemDrop",
	},
	{
		collect: "SupplyChest_Collect",
		kind: "LOOT_SUPPLYCHEST",
		name: "RareSpawn_SupplyChest",
	},
	{
		collect: "Faucet_Collect",
		kind: "LOOT_FAUCET",
		name: "RareSpawn_SupplyFaucet",
	},
	{ collect: "Oddity_Collect", kind: "LOOT_ODDITY", name: "Oddity_" },
	{
		collect: "Container_Collect",
		kind: "LOOT_CONTAINER",
		name: "RareSpawn_Container",
	},
];

const body = (name: string) => {
	const start = looting.indexOf(`public Action ${name}(`);
	expect(start).toBeGreaterThan(-1);
	return looting.slice(start, looting.indexOf("\n}\n", start));
};

describe("hold-[RELOAD] looting", () => {
	test("every loot timer is the player's g_hLootTimer", () => {
		const starts = looting.match(STARTS) ?? [];
		expect(starts.length).toBeGreaterThan(0);
		for (const line of starts) {
			expect(line).toMatch(STORED);
		}
	});

	test("Timer_Looting stops only when a newer timer replaced it", () => {
		expect(body("Timer_Looting")).toMatch(GUARD);
	});

	test("each loot kind is found and collected", () => {
		const timer = body("Timer_Looting");
		for (const { collect, kind, name } of KINDS) {
			expect(looting).toContain(`StrContains(name, "${name}")`);
			expect(looting).toContain(`return ${kind};`);
			const collected = new RegExp(
				`case ${kind}:\\s*\\{\\s*${collect}\\(client, pickup\\);`
			);
			expect(timer).toMatch(collected);
		}
	});
});

const FILES = join(LOOTING, "..", "..");
const source = (path: string) =>
	readFileSync(join(FILES, path), "utf8").replaceAll("\r\n", "\n");

describe("fragment cooldown (#225)", () => {
	const fragments = source("titan-supply/fragments.sp");

	test("taking a fragment starts the wait of that player", () => {
		const start = fragments.indexOf("void Fragments_Collect(");
		const collect = fragments.slice(start, fragments.indexOf("\n}\n", start));
		expect(collect).toContain(
			"g_flFragmentReady[client] = GetEngineTime() + g_cvFragmentCooldown.FloatValue;"
		);
	});

	test("the wait holds back fragments only, and the hint counts it down", () => {
		expect(looting.match(/Fragments_Wait\(client\)/g)).toHaveLength(1);
		expect(looting).toContain(
			"kind == LOOT_FRAGMENT && Fragments_Wait(client) > 0.0"
		);
		expect(looting).toContain(
			"Fragments_PanelText(client, text, sizeof(text));"
		);
	});
});

describe("an answer that comes while the player loads the next map", () => {
	const loot = source("titan-supply/loot.sp");
	const part = (signature: string) => {
		const start = loot.indexOf(signature);
		expect(start).toBeGreaterThan(-1);
		return loot.slice(start, loot.indexOf("\n}\n", start));
	};

	test("is kept, not shown to a player who is not in the game", () => {
		const answer = part("public void TitanAPI_OnEventResult(");
		const guard = answer.indexOf("if (!IsClientInGame(client))");
		expect(guard).toBeGreaterThan(-1);
		expect(answer.indexOf("Loot_ShowLater(client, result);")).toBeGreaterThan(
			guard
		);
		expect(answer.indexOf("Loot_Show(client, result);")).toBeGreaterThan(guard);
	});

	test("is shown once they are, also after another map change", () => {
		const later = part("public Action Timer_LootShowLater(");
		expect(later).toContain("return Plugin_Continue;");
		expect(later).toContain("Loot_Show(client, result);");
		expect(part("static void Loot_ShowLater(")).not.toContain(
			"TIMER_FLAG_NO_MAPCHANGE"
		);
	});
});

describe("loot glow (#146)", () => {
	const outline = source("titan-supply/outline.sp");

	test("each prop gets one glow and no second model", () => {
		expect(outline.match(/CreateEntityByName\(/g)).toHaveLength(1);
		expect(outline).toContain('CreateEntityByName("tf_glow")');
	});

	test("every transmit hook keeps the glow per player", () => {
		// tf_glow is sent to everybody while its always-transmit flag is on.
		expect(outline).toContain("flags & ~FL_EDICT_ALWAYS");
		for (const hook of ["Hook_LootOutline", "Hook_AimedOutline"]) {
			const start = outline.indexOf(`public Action ${hook}(`);
			expect(start).toBeGreaterThan(-1);
			expect(outline.slice(start, outline.indexOf("\n}\n", start))).toContain(
				"Outline_OwnerFor(glow, client)"
			);
		}
	});
});
