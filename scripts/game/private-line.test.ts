// Nobody but the two players may read a private message written in game (#1967).
// The plugins cannot run here, so this reads their sources: titan-chat takes the
// line out before the first thing that shows, stores or sends a chat line, its
// private message files never print to anybody else, and the plugins that react
// to chat lines ask first.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu;
const WORDS_RE = /g_sPrivateWords\[\]\[\] = \{(?<list>[^}]*)\}/u;
const STRING_RE = /"(?<text>[^"]+)"/gu;
const COMMAND_RE = /RegConsoleCmd\("sm_(?<name>\w+)", Command_Dm/gu;
/** Everything that could carry a line to another player, a log, a server or a staff screen. */
const OUTPUT_RE =
	/\b(?:PrintToChatAll|Titan_PrintPlainAll|PrintToServer|PrintToConsoleAll|PrintToConsole|ShowActivity\w*|LogMessage|LogAction|LogToFile\w*|LogToGame|LogError|ServerCommand|FakeClientCommand\w*|TitanAPI_Emit\w*|Say_\w+|Global_\w+|Bubbles_\w+)\s*\(/gu;

/** What the listener does with a private line, and with a line for an open menu. */
const TAKEN_RE =
	/^Dm_TakeLine\(client, message\)\)\s*\{\s*Dm_SetHidden\(client\);\s*return Plugin_Handled;/u;
const DELIVERED_RE =
	/Capture_Deliver\(client, message\);\s*return Plugin_Handled;/u;
const FIRST_OUTPUT_RE = /\b(?:Say_|FakeClientCommand)\w*\(/u;

const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replace(COMMENT_RE, "");

/** The body of the function that starts with `head`. */
const body = (source: string, head: string) => {
	const start = source.indexOf(head);
	expect(start, head).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
};

const say = body(
	read(`${SCRIPTING}/titan-chat/say.sp`),
	"public Action Listener_Say("
);

describe("a private line typed in game", () => {
	test("is taken out before anything shows, logs or sends a chat line", () => {
		const taken = say.indexOf("Dm_TakeLine(client, message)");
		expect(taken).toBeGreaterThan(-1);
		const before = say.slice(0, taken);
		expect(before.match(OUTPUT_RE)).toBeNull();
		expect(before).not.toContain("return Plugin_Handled");
		expect(say.slice(taken)).toMatch(TAKEN_RE);
		for (const output of [
			"Say_Log(",
			"Say_Broadcast(",
			"Say_FormatStyled(",
			"Say_IsSpam(",
			"FakeClientCommand(",
		]) {
			expect(say.indexOf(output), output).toBeGreaterThan(taken);
		}
	});

	test("in an open conversation goes to that conversation only", () => {
		const capture = say.indexOf("Capture_IsActive(client)");
		const held = say.indexOf("Dm_HoldLine(client, message)");
		const first = say.search(FIRST_OUTPUT_RE);
		expect(capture).toBeGreaterThan(-1);
		expect(held).toBeGreaterThan(capture);
		expect(first).toBeGreaterThan(held);
		expect(say.slice(capture, held)).toMatch(DELIVERED_RE);
	});

	test("is never printed, logged or emitted by the private message files", () => {
		const files = readdirSync(join(ROOT, SCRIPTING, "titan-chat")).filter(
			(name) => name.startsWith("dm")
		);
		expect(files.length).toBeGreaterThan(5);
		for (const name of files) {
			const source = read(`${SCRIPTING}/titan-chat/${name}`);
			expect(source.match(OUTPUT_RE), name).toBeNull();
		}
	});

	test("every word that is hidden has its command, and the other way round", () => {
		const list = read(
			`${SCRIPTING}/include/titan/common/private-line.inc`
		).match(WORDS_RE)?.groups?.list;
		const words = [...(list ?? "").matchAll(STRING_RE)].map(
			(match) => match.groups?.text
		);
		const commands = [
			...read(`${SCRIPTING}/titan-chat/dm.sp`).matchAll(COMMAND_RE),
		].map((match) => match.groups?.name);
		expect(words.length).toBeGreaterThan(5);
		expect(commands.toSorted()).toEqual(words.toSorted());
	});

	test("is not answered or sent on by the plugins that react to chat lines", () => {
		const trade = body(
			read("game/server/plugins/tradechat.sp"),
			"public Action OnClientSayCommand("
		);
		expect(trade.indexOf("TitanChat_KeepsPrivate(")).toBeGreaterThan(-1);
		expect(trade.indexOf("TitanChat_KeepsPrivate(")).toBeLessThan(
			trade.indexOf("SendOffer(")
		);
		const sounds = body(
			read(`${SCRIPTING}/titan-saysounds.sp`),
			"public void OnClientSayCommand_Post("
		);
		expect(sounds.indexOf("TitanChat_KeepsPrivate(")).toBeGreaterThan(-1);
		expect(sounds.indexOf("TitanChat_KeepsPrivate(")).toBeLessThan(
			sounds.indexOf("Play_Try(")
		);
	});
});
