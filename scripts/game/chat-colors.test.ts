// Chat colour reset (#747): source pins that keep every chat line on
// Titan_TidyChatLine. The TF2 client draws the hex digits of a colour code
// that ends a line, so a mention at the end of a message read "is AFKFFFFFF".
// The behaviour itself is the live test suite `chatcolors`
// (game/tests/titan-livetest/chatcolors.sp). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
// A plugin-wide name buffer (g_ or s_ prefix), seen by every function of the file.
const GLOBAL_NAME = /^[gs]_/;
// Chat print calls whose format still prints a plain %N name.
const CHAT_CALL =
	/\b(PrintToChat|PrintToChatAll|Titan_PrintToChat|Titan_PrintPlain|Titan_PrintPlainAll|Titan_PrintNamed|Casino_Chat|Casino_ChatAll|Casino_Reply|Casino_ItemMessageAll|Db_PrintToChat)\([^;]*%N/;
// Calls that fill a buffer with a styled name. The helpers themselves pass
// their caller's `maxlen` on and are left out.
const STYLED_NAME =
	/\b(TitanChat_StyledName|TitanChat_FormatName|Objective_ChatName|QL_FormatName|Casino_Name|Db_Name)\([^,;{]+,[^,;{]+,\s*(sizeof\([^)]*\)|[A-Z][A-Z0-9_]+|\d+)\s*[,)]/g;
const SIZE_OF = /^sizeof\((\w+)/;
const CHAR_LINE = /\bchar\b[^;]*;/g;
// A raw chat print, and the team label that starts an item preview line.
const RAW_PRINT = /\bPrintToChat(?:All)?\([^;]*;/g;
const PREVIEW_TEAM = /\b(RED|BLU|SPEC) \|/;
const PREVIEW_NAMED = /Titan_PrintNamed\(client,/g;
const NAME_BYTES = 200;
const SIZES: Record<string, number> = {
	CHAT_MAX_FORMATTED: 512,
	CHAT_MAX_NAME: 192,
	MAX_NAME_LENGTH: 128,
	TITAN_CHAT_FULL_BYTES: 768,
	TITAN_CHAT_LINE_BYTES: 253,
	TITAN_CHAT_NAME_BYTES: NAME_BYTES,
};
/** The value of a size such as `MAX_NAME_LENGTH * 4 + 8`, or null for one it cannot read. */
const sizeBytes = (text: string): number | null => {
	const sum = text
		.split("+")
		.map((part) =>
			part
				.split("*")
				.map((word) => SIZES[word.trim()] ?? Number(word))
				.reduce((a, b) => a * b, 1)
		)
		.reduce((a, b) => a + b, 0);
	return Number.isNaN(sum) ? null : sum;
};
/** The size of the smallest `char <name>[...]` in `code`, or null without one. */
const bufferBytes = (code: string, name: string): number | null => {
	const found: number[] = [];
	for (const [line] of code.matchAll(CHAR_LINE)) {
		const size = new RegExp(`\\b${name}(?:\\[[^\\]]*\\])*\\[([^\\]]+)\\]`).exec(
			line
		)?.[1];
		const bytes = size ? sizeBytes(size) : null;
		if (bytes) {
			found.push(bytes);
		}
	}
	return found.length > 0 ? Math.min(...found) : null;
};
const read = (path: string) =>
	readFileSync(path, "utf8").replaceAll("\r\n", "\n");

const body = (source: string, signature: string) => {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	const end = source.indexOf("\n}\n", start);
	return source.slice(start, end);
};

describe("chat lines end in text, not a colour code", () => {
	const common = read(join(SCRIPTING, "include/titan/common/chat.inc"));
	const stocks = read(join(SCRIPTING, "titan-chat/stocks.sp"));

	test("titan-chat sends every SayText2 line through Titan_TidyChatLine", () => {
		// A long line goes out in parts (#105); every part is tidied.
		const send = body(stocks, "stock void Chat_SendRaw(");
		expect(send).toContain(
			"Titan_NextChatPart(text, pos, part, sizeof(part));"
		);
		expect(send).toContain("bf.WriteString(part);");
		const split = read(join(SCRIPTING, "include/titan/common/chatsplit.inc"));
		expect(body(split, "stock int Titan_NextChatPart(")).toContain(
			"return Titan_TidyChatLine(part, maxlen);"
		);
		expect(body(stocks, "stock void Chat_Reply(")).toContain(
			"Titan_PrintLine(client,"
		);
	});

	test("the shared print helpers go through Titan_PrintLine", () => {
		for (const helper of [
			"stock void Titan_PrintToChat(",
			"stock void Titan_PrintPlain(",
			"stock void Titan_PrintPlainAll(",
			"stock void Titan_PrintRemote(",
		]) {
			const code = body(common, helper).slice(helper.length);
			expect(code).toContain("Titan_PrintLine(");
			expect(code).not.toContain("PrintToChat(client");
			expect(code).not.toContain("PrintToChatAll(");
		}
		// Fewer colours in the names first, then a second line (#2016).
		const line = body(common, "stock void Titan_PrintLine(");
		expect(line).toContain("part[TITAN_CHAT_PRINT_BYTES];");
		expect(line).toContain("Titan_FitChatLine(line, sizeof(part));");
		expect(line).toContain("Titan_NextChatPart(line, pos, part, sizeof(part))");
	});

	test("a SayText2 line holds 252 bytes, a PrintToChat line 249 (#1991)", () => {
		expect(common).toContain("#define TITAN_CHAT_LINE_BYTES 253");
		expect(common).toContain("#define TITAN_CHAT_PRINT_BYTES 250");
	});

	test("a mention resumes the sender's chat paint, else white", () => {
		const mentions = read(join(SCRIPTING, "titan-chat/mentions.sp"));
		const apply = body(mentions, "void Mentions_Apply(");
		expect(apply).toContain(
			'Format(replacement, sizeof(replacement), "%s\\x07%s", replacement, g_Cache[client].chatDye);'
		);
		expect(apply).toContain(
			'Format(replacement, sizeof(replacement), "%s%s", replacement, C_WHITE);'
		);
	});

	test("the API draws the names of a mention, and a late answer costs no line (#1568)", () => {
		const mentions = read(join(SCRIPTING, "titan-chat/mentions.sp"));
		const say = read(join(SCRIPTING, "titan-chat/say.sp"));
		const ask = body(mentions, "bool Mentions_Ask(");
		expect(ask).toContain(
			"TitanAPI_Post(MENTIONS_ROUTE, body, Mentions_OnDrawn"
		);
		expect(ask).toContain("CreateTimer(MENTIONS_WAIT_SECONDS");
		expect(body(mentions, "public void Mentions_OnDrawn(")).toContain(
			"Chat_CleanStyled(styled);"
		);
		// The waiting line goes out before the player's next one and when they leave.
		for (const [source, name] of [
			[say, "void Say_Broadcast("],
			[mentions, "void Mentions_OnDisconnect("],
			[mentions, "public Action Timer_MentionsLate("],
		] as const) {
			expect(body(source, name)).toContain("Mentions_Finish(client);");
		}
		expect(body(mentions, "static void Mentions_Name(")).toContain(
			"CHAT_AFK_TAG"
		);
	});

	test("a !command line shows the styled name", () => {
		// SourceMod still runs a public trigger when the say listener blocks the
		// line (checked on the live server), so titan-chat shows it itself.
		const listener = body(
			read(join(SCRIPTING, "titan-chat/say.sp")),
			"public Action Listener_Say("
		);
		const trigger = listener.slice(listener.indexOf("if (IsChatTrigger())"));
		expect(trigger.indexOf("Say_Broadcast(client, message,")).toBeLessThan(
			trigger.indexOf("bool spoiler")
		);
		expect(trigger).toContain("if (message[0] == '/')");
	});

	test("contract, mission and battle pass notices use the styled name", () => {
		const shared = read(join(SCRIPTING, "titan-quests-law/shared.sp"));
		expect(body(shared, "stock void QL_FormatName(")).toContain(
			"TitanChat_StyledName(client, out, maxlen,"
		);
		expect(body(shared, "stock void QL_PrintItemMessageAll(")).toContain(
			"Titan_PrintLine(client,"
		);
		for (const file of [
			"titan-quests/notices.sp",
			"titan-missions/notices.sp",
			"titan-battlepass/notices.sp",
		]) {
			expect(read(join(SCRIPTING, file))).toContain(
				"char name[TITAN_CHAT_NAME_BYTES];"
			);
		}
	});

	test("the live test suite chatcolors is registered", () => {
		const driver = read(join(ROOT, "game/tests/titan-livetest.sp"));
		expect(driver).toContain('#include "titan-livetest/chatcolors.sp"');
		expect(driver).toContain('"sm_titantest_chatcolors", Command_ChatColors');
		expect(read(join(ROOT, "scripts/game/live/suites.ts"))).toContain(
			'pluginSuite(ctx, "chatcolors", "sm_titantest_chatcolors"'
		);
	});
});

describe("every chat line that names a player uses the styled name (#747)", () => {
	// OnClientConnect: the player is not in game yet, so there is no style.
	const ALLOWED = ["titan-players/connect.sp: is joining."];
	const files = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) {
				return entry.name.startsWith("titan-") ? files(path) : [];
			}
			return entry.name.endsWith(".sp") ? [path] : [];
		});

	test("no chat line prints a plain %N name", () => {
		const found: string[] = [];
		for (const path of files(SCRIPTING)) {
			const rel = path.slice(SCRIPTING.length + 1).replaceAll("\\", "/");
			for (const line of read(path).split("\n")) {
				if (CHAT_CALL.test(line)) {
					const allowed = ALLOWED.some((a) => {
						const [file, text] = a.split(": ");
						return rel === file && line.includes(text);
					});
					if (!allowed) {
						found.push(`${rel}: ${line.trim()}`);
					}
				}
			}
		}
		expect(found).toEqual([]);
	});

	test("no chat line prints a name read with GetClientName", () => {
		// A buffer filled by GetClientName is the plain name. Locals are followed
		// within one function, g_/s_ globals within the file.
		const PRINT =
			/\b(PrintToChat|PrintToChatAll|Titan_Print\w*|Casino_Chat\w*|Casino_Reply|Casino_ItemMessageAll|Db_PrintToChat|QL_Print\w*|Cons_Print\w*|Store_Print\w*)\(([^;]*)\)\s*;/g;
		const NAME = /GetClientName\(\s*[^,]+,\s*(\w+)/g;
		// The name tag preview builds a sample of the tag and dye on the plain name.
		const PLAIN_ON_PURPOSE = ["titan-items/preview.sp"];
		const found: string[] = [];
		for (const path of files(SCRIPTING)) {
			const rel = path.slice(SCRIPTING.length + 1).replaceAll("\\", "/");
			if (PLAIN_ON_PURPOSE.includes(rel)) {
				continue;
			}
			const source = read(path);
			const globals = [...source.matchAll(NAME)]
				.map((m) => m[1])
				.filter((v) => GLOBAL_NAME.test(v));
			for (const fn of source.split("\n}\n")) {
				const names = new Set([
					...globals,
					...[...fn.matchAll(NAME)].map((m) => m[1]),
				]);
				if (names.size === 0) {
					continue;
				}
				for (const call of fn.matchAll(PRINT)) {
					const args = call[2].replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
					for (const name of names) {
						if (new RegExp(`\\b${name}\\b`).test(args)) {
							found.push(`${rel}: ${call[0].split("\n")[0].trim()}`);
						}
					}
				}
			}
		}
		expect(found).toEqual([]);
	});

	test("the name helpers go through TitanChat_StyledName", () => {
		const challenges = read(join(SCRIPTING, "include/titan/challenges.inc"));
		expect(body(challenges, "stock void Objective_ChatName(")).toContain(
			"TitanChat_StyledName(client, out, maxlen,"
		);
		const casino = read(join(SCRIPTING, "include/titan/casino.inc"));
		expect(body(casino, "stock void Casino_Name(")).toContain(
			"TitanChat_StyledName(client, out, maxlen,"
		);
		const dodgeball = read(join(SCRIPTING, "titan-dodgeball/globals.sp"));
		expect(body(dodgeball, "void Db_Name(")).toContain(
			"TitanChat_StyledName(client, out, maxlen,"
		);
	});

	test("a styled name gets room for all its colours (#1644)", () => {
		const small: string[] = [];
		let calls = 0;
		for (const path of files(SCRIPTING)) {
			const rel = path.slice(SCRIPTING.length + 1).replaceAll("\\", "/");
			const source = read(path);
			for (const fn of source.split("\n}\n")) {
				for (const [call, , size] of fn.matchAll(STYLED_NAME)) {
					calls += 1;
					const buffer = SIZE_OF.exec(size)?.[1];
					const bytes = buffer
						? (bufferBytes(fn, buffer) ?? bufferBytes(source, buffer))
						: sizeBytes(size);
					if (!(bytes && bytes >= NAME_BYTES)) {
						small.push(`${rel}: ${call} (${bytes ?? "unknown size"})`);
					}
				}
			}
		}
		expect(calls).toBeGreaterThan(100);
		expect(small).toEqual([]);
	});

	test("a line with a styled name is formatted whole, not cut at 254 bytes (#2016)", () => {
		const common = read(join(SCRIPTING, "include/titan/common/chat.inc"));
		for (const helper of [
			"stock void Titan_PrintToChat(",
			"stock void Titan_PrintPlain(",
			"stock void Titan_PrintPlainAll(",
		]) {
			expect(body(common, helper)).toContain(
				"char buffer[TITAN_CHAT_FULL_BYTES];"
			);
		}
		const named = body(common, "stock void Titan_PrintNamed(");
		expect(named).toContain("char line[TITAN_CHAT_FULL_BYTES];");
		expect(named).toContain('Titan_PrintLine(client, "", line);');
		const casino = read(join(SCRIPTING, "include/titan/casino.inc"));
		for (const helper of [
			"stock void Casino_Chat(",
			"stock void Casino_Reply(",
			"stock void Casino_ChatAll(",
			"stock void Casino_ItemMessageAll(",
		]) {
			expect(body(casino, helper)).toContain("Titan_PrintLine(");
		}
	});

	test("the private preview lines are cut cleanly too (#1644)", () => {
		const prefix = read(join(SCRIPTING, "titan-chat/prefix.sp"));
		const own = body(prefix, "void Prefix_Preview(");
		expect(own).toContain("Titan_PrintNamed(client,");
		expect(own.match(RAW_PRINT)).toBeNull();
		const preview = read(join(SCRIPTING, "titan-items/preview.sp"));
		const raw = (preview.match(RAW_PRINT) ?? []).filter((call) =>
			PREVIEW_TEAM.test(call)
		);
		expect(raw).toEqual([]);
		expect(preview.match(PREVIEW_NAMED)?.length).toBe(11);
	});
});
