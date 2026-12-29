// The first minutes of a player on a server: a full server says so while the
// map loads, the welcome page covers nothing the player uses, and !help says
// the address of a page once. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SCRIPTING } from "./plugin-deps";

const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
/** The text of one function, from its name to the closing brace. */
const body = (source: string, head: string) => {
	const from = source.indexOf(head);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}\n", from));
};

describe("reserved slots (#4870)", () => {
	const reserved = read("titan-server/reserved.sp");

	test("the first check runs when the Steam account is known", () => {
		expect(
			body(read("titan-server.sp"), "public void OnClientAuthorized(")
		).toContain("Reserved_OnClientAuthorized(client, auth);");
	});

	test("it never refuses who was let in before, or lets anybody in", () => {
		expect(body(reserved, "void Reserved_OnClientAuthorized(")).toContain(
			"Reserved_WasAdmitted(client)"
		);
		const early = body(reserved, "public Action Timer_ReservedEarly(");
		expect(early).toContain("Reserved_WasAdmitted(client)");
		expect(early).toContain("TitanLoad_Loaded");
		expect(early).not.toContain("Reserved_Admit(");
	});

	test("both checks give the same reason", () => {
		expect(reserved.match(/Reserved_Refuse\(client, /g)).toHaveLength(2);
		expect(reserved.match(/KickClient\(client, /g)).toHaveLength(2);
	});
});

describe("welcome page (#4871, #4872)", () => {
	const welcome = read("titan-server/join.sp");

	test("a menu, the upgrade station and a vote come first", () => {
		const busy = body(welcome, "static bool Join_IsBusy(");
		expect(busy).toContain("GetClientMenu(client) != MenuSource_None");
		expect(busy).toContain("m_bInUpgradeZone");
		expect(busy).toContain("AfkVotes_IsVoteOn()");
	});

	test("it asks again right before it opens", () => {
		const open = body(welcome, "static void Join_OpenWelcome(");
		const shown = open.indexOf("Titan_ShowMOTD(");
		expect(open.indexOf("!Join_CanWelcome(client)")).toBeGreaterThan(-1);
		expect(open.indexOf("Join_IsBusy(client)")).toBeGreaterThan(-1);
		expect(shown).toBeGreaterThan(open.indexOf("Join_IsBusy(client)"));
	});

	test("it stays closed with web pages off in TF2", () => {
		expect(body(welcome, "public Action Timer_JoinWelcome(")).toContain(
			'"cl_disablehtmlmotd"'
		);
		const answer = body(welcome, "public void Join_OnPagesQueried(");
		const off = answer.indexOf("StringToInt(cvarValue) != 0");
		const stop = answer.indexOf("return;\n\t}\n\tJoin_AskWelcomeLink(");
		expect(off).toBeGreaterThan(-1);
		expect(stop).toBeGreaterThan(off);
	});
});

test("!help leaves the address of a page to motd.sp, which says it (#4873)", () => {
	const motd = read("titan-players/motd.sp");
	const says = 'PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE,';
	expect(body(motd, "void Motd_OpenUrl(")).toContain(says);
	expect(body(motd, "void Motd_OpenSite(")).toContain(says);
	expect(read("titan-players/help_actions.sp")).not.toContain(says);
});
