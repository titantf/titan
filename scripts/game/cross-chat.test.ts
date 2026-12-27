// Auto cross-server chat (titantf/titan#813): source pins of titan-chat's side.
// The relay rules of the API are tested in
// apps/server/src/services/game/players-chat/cross-chat.test.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-chat"
);
const read = (name: string) =>
	readFileSync(join(DIR, name), "utf8").replaceAll("\r\n", "\n");

const body = (source: string, signature: string) => {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
};

const say = read("say.sp");
const relay = read("global.sp");

describe("cross-server chat in titan-chat", () => {
	test("a relayed line has a grey server tag and no IRC tag", () => {
		for (const file of readdirSync(DIR).filter((f) => f.endsWith(".sp"))) {
			expect(read(file)).not.toContain("IRC |");
		}
		expect(body(relay, "static void Global_Deliver(")).toContain(
			'"\\x01%s(%s) \\x01%s", C_GREY, server, styled'
		);
	});

	test("a line starts with its state, on this server and on the others (#1535)", () => {
		expect(body(say, "void Say_FormatStyled(")).toContain(
			"Say_StateTag(client, teamOnly, state, sizeof(state));"
		);
		const state = body(say, "static void Say_StateTag(");
		expect(state).toContain(
			"Titan_ChatState(false, true, teamOnly, g_Cache[client].specTag,"
		);
		expect(state).toContain(
			"Titan_ChatState(!IsPlayerAlive(client), false, teamOnly, g_Cache[client].deadTag,"
		);
	});

	test("a line is offered only after the capture, gag, command and spam checks", () => {
		const listener = body(say, "public Action Listener_Say(");
		const order = [
			"Capture_IsActive(client)",
			"Chat_IsGagged(client)",
			"IsChatTrigger()",
			"Say_IsSpam(client, message)",
			"Say_IsCrossChat(client, message, teamOnly)",
			"Say_Log(client, message, false, teamOnly, styled, crossChat)",
		].map((code) => listener.indexOf(code));
		expect(order).not.toContain(-1);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});

	test("team chat, commands and muted players stay on their server", () => {
		const rule = body(say, "static bool Say_IsCrossChat(");
		for (const part of [
			"!teamOnly",
			"message[0] != '!'",
			"message[0] != '/'",
			"!Say_IsExemptTrigger(message)",
			"!(g_bBaseComm && BaseComm_IsClientMuted(client))",
		]) {
			expect(rule).toContain(part);
		}
	});

	test("the sender's server prints its own line once, without the tag", () => {
		const listener = body(say, "public Action Listener_Say(");
		expect(listener).toContain("Say_Broadcast(client, message, teamOnly,");
		expect(listener).not.toContain("Global_Deliver");
		expect(body(relay, "static void Global_Print(")).toContain(
			"if (Global_Seen(id))"
		);
	});

	test("a listen call that never comes back does not close the relay", () => {
		const listen = body(relay, "void Global_Listen()");
		expect(listen).toContain(
			"GetEngineTime() - g_fListenAt < GLOBAL_LISTEN_LOST"
		);
		expect(listen).toContain("OnGlobalListen, g_iListenCall, 0,");
		expect(body(relay, "public void OnGlobalListen(")).toContain(
			"if (data != g_iListenCall)"
		);
	});

	test("a player with global chat off still sees their own !gc line", () => {
		expect(body(relay, "static void Global_Deliver(")).toContain(
			"(i != author && (!g_Cache[i].globalChat || g_Cache[i].hideChat))"
		);
	});

	test("the event says it is offered and leaves at the next tick", () => {
		const log = body(say, "void Say_Log(");
		expect(log).toContain('payload.SetBool("crossChat", crossChat);');
		expect(log).toContain("TitanAPI_RequestFlush();");
	});
});
