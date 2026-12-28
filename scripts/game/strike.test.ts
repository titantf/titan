// titan-admin strikes (strike.sp, #221): source pins. The plugin sends
// `admin.strike` for one player and prints the answer; the website alone
// counts, bans and writes the staff log. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const LOCAL_BAN_RE = /\b(?:BanIdentity|BanClient|KickClient|ServerCommand)\(/u;
const LOG_ACTION_RE = /\bLogAction\(/u;
const OPTIONAL_BLOCK_RE =
	/#undef REQUIRE_PLUGIN\n(?:#(?:tryinclude|include) <[^>]+>\n)*#include <adminmenu>\n/u;

/** Body of `name` (from its header to the next top-level closing brace). */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	const end = source.indexOf("\n}\n", start);
	return source.slice(start, end);
}

describe("titan-admin strikes", () => {
	const main = read("titan-admin.sp");
	const strike = read("titan-admin/strike.sp");
	const command = fn(strike, "public Action Admin_Strike(");
	const give = fn(strike, "static void Strike_Give(");
	const result = fn(strike, "public void Strike_OnResult(");
	const menuTarget = fn(strike, "static int Strike_MenuTarget(");
	const reasonMenu = fn(strike, "public int Strike_ReasonMenu(");

	test("the command and the menu item need the kick flag", () => {
		expect(strike).toContain(
			'RegAdminCmd("sm_strike", Admin_Strike, ADMFLAG_KICK,'
		);
		expect(strike).toContain('category, "sm_strike", ADMFLAG_KICK)');
	});

	test("the reason comes from the whole line: TF2 splits arguments at an apostrophe", () => {
		const reason = fn(read("titan-admin/warn.sp"), "void Admin_ReadReason(");
		expect(reason).toContain("GetCmdArgString(line, sizeof(line));");
		expect(command).toContain("Admin_ReadReason(");
		expect(
			fn(read("titan-admin/warn.sp"), "public Action Admin_Warn(")
		).toContain("Admin_ReadReason(");
	});

	test("one player per strike, never a group or a bot", () => {
		expect(command).toContain(
			"COMMAND_FILTER_NO_MULTI | COMMAND_FILTER_NO_BOTS"
		);
		expect(command).toContain("int targets[1];");
	});

	test("the website bans and logs, not the plugin", () => {
		expect(strike).not.toMatch(LOCAL_BAN_RE);
		// log.sp sends every LogAction to the website: the strike would be there twice.
		expect(strike).not.toMatch(LOG_ACTION_RE);
		expect(give).toContain("LogMessage(");
	});

	test("a strike needs a reason", () => {
		expect(give).not.toContain("Bans_Reason(reason");
		expect(give).toContain("strlen(text) < STRIKE_MIN_REASON");
		expect(give.indexOf("STRIKE_MIN_REASON")).toBeLessThan(
			give.indexOf("TitanAPI_EmitWithCallback(")
		);
	});

	test("the count comes from the website's answer only", () => {
		expect(give).not.toContain("Strike_Tell(");
		const retry = result.indexOf("TitanEvent_Retry");
		const refused = result.indexOf("status != TitanEvent_Applied");
		const told = result.indexOf("Strike_Tell(");
		expect(retry).toBeGreaterThan(-1);
		expect(refused).toBeGreaterThan(retry);
		expect(told).toBeGreaterThan(refused);
		expect(result).toContain('result.GetInt("active")');
	});

	test("the menu keeps a userid and checks it again at the reason", () => {
		expect(strike).toContain("IntToString(GetClientUserId(target)");
		expect(menuTarget).toContain("GetClientOfUserId(g_iStrikeTarget[client])");
		expect(menuTarget).toContain("CanUserTarget(client, target)");
		expect(reasonMenu.indexOf("Strike_MenuTarget(client)")).toBeLessThan(
			reasonMenu.indexOf("Strike_Give(")
		);
	});

	test("the admin menu stays optional", () => {
		expect(main).toMatch(OPTIONAL_BLOCK_RE);
		expect(fn(main, "public void OnAllPluginsLoaded(")).toContain(
			"Strike_FindAdminMenu();"
		);
		expect(fn(main, "public void OnLibraryRemoved(")).toContain(
			"Strike_AdminMenuGone();"
		);
	});

	test("a strike from the website reaches the player", () => {
		expect(fn(main, "public void TitanAPI_OnNotice(")).toContain(
			"Strike_OnNotice(client, data);"
		);
		expect(fn(strike, "void Strike_OnNotice(")).toContain(
			"TitanAPI_SanitizeRemoteText("
		);
	});

	test("a long reason is not lost: the chat line can go on in a second one", () => {
		// PrintToChat drops a line over 250 bytes; a reason has up to 300 characters.
		expect(fn(strike, "static void Strike_Tell(")).toContain(
			'Titan_PrintToChat(client, "You got a strike from staff: %s", reason);'
		);
		expect(result).toContain(
			'Titan_PrintToChat(actor, "%s got strike %d of %d: %s"'
		);
	});
});
