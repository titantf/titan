// titan-admin `!calladmin` / `!call` (call.sp, call_send.sp, #1875): source pins. The website
// decides the waits and posts on Discord; the plugin tells the player only what
// really happened. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	STAFF_CALL_REASON_MAX,
	STAFF_CALL_REASON_MIN,
	STAFF_CALL_TARGET_SECONDS,
	STAFF_CALL_WAIT_SECONDS,
} from "../../packages/game-contract/src/domains/server-staff-call";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const LOG_ACTION_RE = /\bLogAction\(/u;
const BODY_KEY_RE = /body\.SetString\("(?<key>\w+)"/gu;

/** Body of `name` (from its header to the next top-level closing brace). */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("titan-admin player calls", () => {
	const main = read("titan-admin.sp");
	const call = `${read("titan-admin/call.sp")}\n${read("titan-admin/call_send.sp")}`;
	const finish = fn(call, "static void StaffCall_Finish(");
	const answer = fn(call, "static void StaffCall_Answer(");
	const send = fn(call, "void StaffCall_Send(");

	test("both names are player commands of the same handler", () => {
		expect(main).toContain('#include "titan-admin/call.sp"');
		expect(fn(main, "public void OnPluginStart(")).toContain(
			"StaffCall_Init();"
		);
		expect(call).toContain('RegConsoleCmd("sm_calladmin", Command_Call,');
		expect(call).toContain('RegConsoleCmd("sm_call", Command_Call,');
	});

	test("the limits are those of the website", () => {
		expect(call).toContain(`#define CALL_WAIT ${STAFF_CALL_WAIT_SECONDS}\n`);
		expect(call).toContain(
			`#define CALL_TARGET_WAIT ${STAFF_CALL_TARGET_SECONDS}\n`
		);
		expect(call).toContain(
			`#define CALL_MIN_REASON ${STAFF_CALL_REASON_MIN}\n`
		);
		// One more for the end of the string.
		expect(call).toContain(
			`#define CALL_REASON_LEN ${STAFF_CALL_REASON_MAX + 1}\n`
		);
	});

	test("the post has the fields of the contract, nothing else", () => {
		expect(call).toContain('#define CALL_ROUTE "/server/staff-call"');
		const keys = [...send.matchAll(BODY_KEY_RE)].map((m) => m.groups?.key);
		expect(keys).toEqual([
			"callerName",
			"callerSteamId",
			"map",
			"reason",
			"targetName",
			"targetSteamId",
		]);
	});

	test("goes to the website without the `admin` capability (#3159)", () => {
		expect(send).not.toContain("Admin_CanEmit");
		expect(send).toContain("if (g_bApi && GetFeatureStatus(");
	});

	test("no bots, no groups and not yourself; IP addresses never leave", () => {
		expect(fn(call, "static void StaffCall_ShowPlayers(")).toContain(
			"target != client && Admin_IsHuman(target)"
		);
		expect(fn(call, "public Action Command_Call(")).toContain(
			"COMMAND_FILTER_NO_MULTI | COMMAND_FILTER_NO_BOTS"
		);
		expect(send).toContain("if (client == target)");
		expect(send.indexOf("IpBans_Redact(")).toBeLessThan(
			send.indexOf("LogMessage(")
		);
	});

	test("text of players goes out as whole characters", () => {
		expect(main).toContain("#include <titan/common/utf8>");
		const post = send.indexOf("body.SetString(");
		for (const text of ["text", "name", "targetName"]) {
			const clean = send.indexOf(`StaffCall_Clean(${text});`);
			expect(clean).toBeGreaterThan(-1);
			expect(clean).toBeLessThan(post);
		}
		// Cleaned before addresses are masked.
		expect(send.indexOf("StaffCall_Clean(text);")).toBeLessThan(
			send.indexOf("IpBans_Redact(")
		);
		// Characters, not bytes, like the website.
		expect(send).toContain("StaffCall_Length(text) < CALL_MIN_REASON");
		// The arguments of the engine split "can't" and are cut at their buffer.
		expect(call).not.toContain("GetCmdArg(");
	});

	test("a lost answer is not called a failed call", () => {
		const onAnswer = fn(call, "public void StaffCall_OnAnswer(");
		expect(onAnswer).toContain('!StrEqual(error, "offline")');
		expect(onAnswer).toContain("status >= 500");
		const unsure = answer.indexOf("StrEqual(result, CALL_UNSURE)");
		expect(unsure).toBeGreaterThan(-1);
		expect(unsure).toBeLessThan(answer.indexOf("result[0] != '\\0'"));
		expect(answer).toContain("we do not know if staff got your call");
	});

	test("an answer that comes during a map change waits for the caller", () => {
		const wait = fn(call, "static void StaffCall_FinishInGame(");
		expect(wait).toContain("GetGameTime() >= CALL_JOIN_TIME");
		expect(wait).toContain("CreateDataTimer(3.0, StaffCall_Later, later);");
	});

	test("a reason that starts with another player's name asks who is meant", () => {
		const command = fn(call, "public Action Command_Call(");
		expect(command.indexOf("StaffCall_AskWho(")).toBeLessThan(
			command.indexOf("StaffCall_FromMenu(")
		);
		expect(fn(call, "static bool StaffCall_AskWho(")).not.toContain(
			"StaffCall_Send("
		);
	});

	test("a word from the middle of a name reports nobody", () => {
		const command = fn(call, "public Action Command_Call(");
		const asks = command.indexOf("!StaffCall_StartsName(targets[0], pattern)");
		expect(asks).toBeGreaterThan(-1);
		expect(asks).toBeLessThan(command.indexOf("StaffCall_Send("));
	});

	test("a call that was refused tells no staff in game", () => {
		const told = finish.indexOf("StaffCall_TellStaff(");
		expect(finish.indexOf('"wait"')).toBeLessThan(told);
		expect(finish.indexOf('"duplicate"')).toBeLessThan(told);
	});

	test("only `sent` says that staff got it on Discord", () => {
		const got = answer.indexOf("Staff got your call about %s on Discord");
		expect(got).toBeGreaterThan(answer.indexOf('"sent"'));
		expect(got).toBeLessThan(answer.indexOf('"queued"'));
		expect(call).toContain('#define CALL_PAGE "titan.tf/support/report"');
		expect(answer).toContain("CALL_PAGE");
	});

	test("staff in game read it, not the caller or the player it is about", () => {
		const tell = fn(call, "static int StaffCall_TellStaff(");
		expect(tell).toContain("client == caller || client == target");
		expect(tell).toContain("!Admin_IsStaff(client)");
		// log.sp sends every LogAction to the website as a staff action.
		expect(call).not.toMatch(LOG_ACTION_RE);
	});

	test("moderators are staff too: they have `o`, not `b`", () => {
		expect(fn(read("titan-admin/globals.sp"), "bool Admin_IsStaff(")).toContain(
			"ADMFLAG_GENERIC | ADMFLAG_CUSTOM1 | ADMFLAG_ROOT"
		);
		const presence = read("titan-admin/presence.sp");
		expect(fn(presence, "public Action Presence_Sample(")).toContain(
			"!Admin_IsStaff(client)"
		);
		expect(fn(presence, "static void Presence_Report(")).toContain(
			"Admin_IsStaff(client)"
		);
	});

	test("!report about a player opens the staff call, not a bug report", () => {
		const menu = fn(read("titan-chat/report.sp"), "public int Menu_Report(");
		const opens = menu.indexOf('FakeClientCommand(client, "sm_call")');
		expect(opens).toBeGreaterThan(-1);
		expect(opens).toBeLessThan(menu.indexOf("Report_Send("));
	});

	test("!report says submitted only when the website has it", () => {
		const report = read("titan-chat/report.sp");
		const result = fn(report, "public void OnReportResult(");
		expect(fn(report, "static void Report_Send(")).not.toContain(
			"has been submitted"
		);
		expect(result.indexOf("TitanEvent_Applied")).toBeLessThan(
			result.indexOf("has been submitted")
		);
	});
});
