// "titan.tf | " starts only what answers a player's command or menu, a refusal or an error (titantf/titan#7027).
// Reads every chat call of our plugins, so a new line to everybody or with a player's styled name cannot get the
// tag again, and pins how titan-chattag decides it for the lines of other plugins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const SOURCE = /\.(?:sp|inc)$/u;
// Vendored as released: titan-chattag handles its lines.
const SKIP = /\/tests\/|plugins\/umc\//u;
const COMMENT = /^[ \t]*(?:\/\/|\/?\*).*$/gmu;
const FUNCTION = /^\S.*\)[ \t]*(?:\/\/.*)?\n\{/gmu;
const CALL =
	/\b(?<name>Titan_PrintToChat|PrintToChat|PrintToChatAll|Titan_PrintNamed|Titan_PrintLine|\w+_Reply)\((?<to>\w+(?:\[\w+\])?)?/gu;
/** These helpers write the tag themselves. */
const WITH_TAG =
	/^(?:Titan_PrintToChat|(?:Chat|Players|Plus|Cosmetics|Seasonal|Casino)_Reply)$/u;
const TAG =
	/\b(?!TITAN_COLOR_TAG|TITAN_TAG_NAMES|TITAN_TAG_TEXT_COLOR)(?:[A-Z]+_)*(?:TAG|PREFIX)(?:_PLAIN)?\b/u;
const TEXT = /"(?:[^"\\\n]|\\.)*"/gu;
const STYLED =
	/(?:TitanChat_StyledName|Format_Name)\([^,]+, (?<variable>\w+)/gu;
const LOOP_END = /^\t\}/mu;

interface Chat {
	all: boolean;
	loop: boolean;
	named: boolean;
	statement: string;
}

/** True when the code before a call to `to` is still inside a loop over all players with that variable. */
function inLoop(before: string, to: string): boolean {
	const start = before.lastIndexOf(`for (int ${to} = 1; ${to} <= MaxClients`);
	return start !== -1 && !LOOP_END.test(before.slice(start));
}

/** The chat calls of one source that write our tag. */
function tagged(text: string): Chat[] {
	const source = text.replaceAll("\r\n", "\n").replace(COMMENT, "");
	const functions = [...source.matchAll(FUNCTION)].map(({ index }) => index);
	const found: Chat[] = [];
	for (const { index, groups } of source.matchAll(CALL)) {
		const line = source.slice(source.lastIndexOf("\n", index) + 1, index);
		const statement = source.slice(index, source.indexOf(");", index) + 2);
		const name = groups?.name ?? "";
		if (
			line.includes("void ") ||
			!(WITH_TAG.test(name) || TAG.test(statement.replace(TEXT, "")))
		) {
			continue;
		}
		const to = groups?.to ?? "";
		const start = functions.findLast((at) => at < index) ?? 0;
		const before = source.slice(start, index);
		const words = new Set(statement.replace(TEXT, "").match(/\w+/gu));
		found.push({
			all: name === "PrintToChatAll" || to === "0",
			loop: to !== "" && inLoop(before, to),
			named: [...before.matchAll(STYLED)].some((match) =>
				words.has(match.groups?.variable ?? "")
			),
			statement,
		});
	}
	return found;
}

const calls = ["tf/addons/sourcemod/scripting", "server/plugins"].flatMap(
	(dir) =>
		readdirSync(join(GAME, dir), { recursive: true, encoding: "utf8" })
			.map((file) => `${dir}/${file.replaceAll("\\", "/")}`)
			.filter((file) => SOURCE.test(file) && !SKIP.test(file))
			.flatMap((file) =>
				tagged(readFileSync(join(GAME, file), "utf8")).map((call) => ({
					...call,
					file,
				}))
			)
);
const told = (list: typeof calls) =>
	list.map(({ file, statement }) => `${file}: ${statement}`);

describe("the tag is only on answers (#7027)", () => {
	test("the check finds the lines it is for", () => {
		expect(calls.length).toBeGreaterThan(500);
		const [all] = tagged(
			'void A()\n{\n\tPrintToChatAll("%sHello.", TITAN_TAG);\n}\n'
		);
		expect(all).toMatchObject({ all: true, loop: false, named: false });
		const [loop] = tagged(
			'void A()\n{\n\tfor (int i = 1; i <= MaxClients; i++)\n\t{\n\t\tTitan_PrintToChat(i, "Hello.");\n\t}\n}\n'
		);
		expect(loop).toMatchObject({ all: false, loop: true });
		const [named] = tagged(
			'void A(int client)\n{\n\tTitanChat_StyledName(client, name, sizeof(name));\n\tChat_Reply(client, "%s is here.", name);\n}\n'
		);
		expect(named).toMatchObject({ all: false, named: true });
		expect(
			tagged('void A()\n{\n\tPrintToChatAll(TITAN_PLAIN ... "TAG");\n}\n')
		).toEqual([]);
	});

	test("no line to everybody has it", () => {
		expect(told(calls.filter(({ all, loop }) => all || loop))).toEqual([]);
	});

	test("no line that shows a player's name loadout has it", () => {
		expect(told(calls.filter(({ named }) => named))).toEqual([]);
	});

	test("there is no helper for a line to everybody with the tag", () => {
		const chat = readFileSync(
			join(GAME, "tf/addons/sourcemod/scripting/include/titan/common/chat.inc"),
			"utf8"
		);
		expect(chat).toContain("stock void Titan_PrintPlainAll(");
		expect(chat).not.toContain("Titan_PrintToChatAll");
	});
});

describe("titan-chattag gives it to another plugin's answer only", () => {
	const plugin = readFileSync(
		join(GAME, "server/plugins/titan-chattag.sp"),
		"utf8"
	);
	const fn = (head: string) => {
		const start = plugin.indexOf(head);
		expect(start).toBeGreaterThan(0);
		return plugin.slice(start, plugin.indexOf("\n}\n", start));
	};

	test("a command, a chat line and a menu choice count as a question", () => {
		expect(plugin).toContain('AddCommandListener(OnAnyCommand, "");');
		const asked = fn("public Action OnAnyCommand(");
		for (const text of ['"menuselect"', '"sm_"', '"say"', '"say_team"']) {
			expect(asked).toContain(text);
		}
		expect(asked).toContain("g_iAskedTick[client] = GetGameTickCount();");
		// It only listens: no command is stopped here.
		expect(asked).not.toContain("Plugin_Handled");
		expect(asked).not.toContain("Plugin_Stop");
	});

	test("an answer goes to one player, in the tick of their question", () => {
		const answers = fn("bool Line_Answers(");
		expect(answers).toContain("line.count == 1 ?");
		expect(answers).toContain("g_iAskedTick[client] != line.tick");
		// The last voter's menu choice ends the vote: the result is no answer.
		expect(answers).toContain("g_bAskedMenu[client] && line.vote");
		// PrintToChatAll sends one message to each player.
		expect(answers).toContain("!Line_IsSame(line, client, index - 1)");
		expect(answers).toContain("!Line_IsSame(line, client, index + 1)");
	});

	test("a line with a name loadout loses it, also one of our own", () => {
		const rewrite = fn("bool Rewrite(");
		expect(rewrite).toContain("bool tagged = own ? !named : answer;");
		expect(rewrite).toContain("tagged ? TITAN_TAG : g_sPlain");
		const names = readFileSync(
			join(GAME, "server/plugins/titan-chattag/names.sp"),
			"utf8"
		);
		expect(names).not.toContain("TITAN_TAG,");
	});
});
