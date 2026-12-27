// The staff log on the website holds what a plugin tells LogAction (titan-admin/log.sp), and
// nothing else: these staff commands and menu items changed something and left no line there.
// Add a new staff command that changes something here. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const PLUGINS = "game/server/plugins";
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

/** The body of a function that starts at the left edge of its file. */
function body(source: string, name: string): string {
	const head = new RegExp(
		`^(?:[\\w:]+ )*(?:\\w+:)?${name}\\([^\\n]*\\)\\n\\{`,
		"mu"
	);
	const start = source.search(head);
	return start < 0 ? "" : source.slice(start, source.indexOf("\n}", start));
}

const TF2X = [
	"Command_Enable",
	"Command_Disable",
	"Command_Recache",
	"Command_SetMod",
	"Command_AprilFools",
];

/** File, the call that writes the line, and the functions that must make it. */
const LOGGED: [file: string, call: string, functions: string[]][] = [
	[
		`${SCRIPTING}/titan-admin/commands.sp`,
		"LogAction(",
		["Admin_Respawn", "Admin_GoTo", "Admin_Bring"],
	],
	[
		`${SCRIPTING}/titan-supply/commands.sp`,
		"Commands_Log(",
		[
			"Command_SupplyDrop",
			"Command_Vault",
			"Command_SupplyChest",
			"Commands_Container",
			"Command_SupplyFaucet",
			"Command_ItemDrop",
			"Command_SpawnGems",
			"Command_SpawnGold",
			"Command_SpawnBadges",
			"Command_SpawnXp",
			"Command_SpawnOddities",
			"Command_SpawnCrumpkins",
		],
	],
	[`${SCRIPTING}/titan-supply/commands.sp`, "LogAction(", ["Commands_Log"]],
	[
		`${SCRIPTING}/titan-seasonal/boss.sp`,
		"LogAction(",
		["Command_SpawnBoss", "Command_DeleteBosses"],
	],
	[
		`${SCRIPTING}/titan-seasonal/calendar.sp`,
		"LogAction(",
		["Command_ForceHoliday"],
	],
	[
		`${SCRIPTING}/titan-seasonal/horde.sp`,
		"LogAction(",
		["Command_SpawnHorde"],
	],
	[
		`${SCRIPTING}/titan-seasonal/newyear.sp`,
		"LogAction(",
		["NewYear_StartTest"],
	],
	[
		`${SCRIPTING}/titan-seasonal/rickmay.sp`,
		"LogAction(",
		["Command_SpawnStatues"],
	],
	[
		`${SCRIPTING}/titan-seasonal/spells.sp`,
		"LogAction(",
		["Command_SpawnRareSpells"],
	],
	[
		`${SCRIPTING}/titan-seasonal/victory.sp`,
		"LogAction(",
		["Command_FireworksTest"],
	],
	[`${SCRIPTING}/titan-chat/tips.sp`, "LogAction(", ["Command_NextTip"]],
	[`${PLUGINS}/titan-mapfetch.sp`, "LogAction(", ["Command_FetchMap"]],
	[
		`${PLUGINS}/TF2_DrivableVehicles.sp`,
		"LogAction(",
		[
			"Command_SpawnVehicle",
			"Command_RemoveVehicle",
			"Command_RemoveVehicleAll",
		],
	],
	[`${PLUGINS}/tf2x10.sp`, "LogAction(", TF2X],
	[`${PLUGINS}/tf2x1000.sp`, "LogAction(", TF2X],
	[
		`${PLUGINS}/umc/umc-core.sp`,
		"LogAction(",
		["Command_SetNextmap", "Command_Reload", "Command_StopVote"],
	],
	[`${PLUGINS}/umc/umc-votecommand.sp`, "LogAction(", ["Command_Vote"]],
	[
		`${PLUGINS}/umc/umc-adminmenu.sp`,
		"LogAction(",
		["DoMapVote", "DoMapChange"],
	],
];

describe("the staff log", () => {
	for (const [file, call, functions] of LOGGED) {
		test(`${file.split("/").slice(-2).join("/")}: ${call.slice(0, -1)}`, () => {
			const source = read(file);
			expect(
				functions.filter((name) => !body(source, name).includes(call))
			).toEqual([]);
		});
	}

	test("the three cash commands write a line per player, not for the console", () => {
		const lines = read(`${PLUGINS}/cash.sp`).match(
			/if\(client > 0\) LogAction\(/gu
		);
		expect(lines).toHaveLength(3);
	});
});

describe("the admin menu", () => {
	const umc = read(`${PLUGINS}/umc/umc-adminmenu.sp`);

	test("Back in 'set next map' stays in 'set next map'", () => {
		const back = body(umc, "HandleMM_NextMap");
		expect(back).toContain("CreateGroupMenu(HandleGM_NextMap,");
		expect(back).not.toContain("HandleGM_ChangeMap");
	});

	test("an empty map menu is not shown", () => {
		expect(body(umc, "DisplayMapMenu")).toContain("menu != INVALID_HANDLE");
	});

	for (const file of ["tf2x10.sp", "tf2x1000.sp"]) {
		test(`${file}: the recache item has a name and answers in chat`, () => {
			const item = body(read(`${PLUGINS}/${file}`), "AdminMenu_Recache");
			expect(item).not.toContain("cvarEnabled");
			expect(item).toContain("SetCmdReplySource(SM_REPLY_TO_CHAT)");
		});
	}

	test("votemute.sp answers a menu pick in chat", () => {
		expect(body(read(`${PLUGINS}/votemute.sp`), "Menu_Player")).toContain(
			"SetCmdReplySource(SM_REPLY_TO_CHAT)"
		);
	});
});
