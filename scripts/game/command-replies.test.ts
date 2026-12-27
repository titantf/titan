// Answers of chat commands: ReplyToCommand also goes to a console, which prints colour codes as text, so it
// takes TITAN_TAG_PLAIN (titan-chattag colours it in chat). Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const SCRIPTING = "tf/addons/sourcemod/scripting";
/** A third-party tool for developers with its own coloured lists. */
const DEV_TOOL = "sm_dev_cmds";

/** The colour codes are fine in an answer that looks where it goes first (GetCmdReplySource). */
const COLOURED_REPLY =
	/\bReplyToCommand\((?![^;]*GetCmdReplySource)[^;]*(?:\b(?:TITAN_CHAT_TAG|TITAN_TAG|TITAN_LEGENDS_TAG|CHAT_TAG|TITAN_COLOR\w*)\b|\\x0[1-8])[^;]*;/gu;
/** A raw chat call whose text ends in a colour code: the client shows its hex digits (#747). Titan_Print* strips it. */
const ENDS_IN_COLOUR =
	/\b(?:PrintToChat(?:All)?|ReplyToCommand|\w+_Reply)\(.*(?:\\x07[0-9A-F]{6}|\\x0[1-6])"[,)].*/giu;
/** What follows the plugin name in a path. */
const AFTER_PLUGIN = /(?:\.sp$|\/.*$)/u;

const sources = [SCRIPTING, "server/plugins"].flatMap((dir) =>
	readdirSync(join(GAME, dir), { encoding: "utf8", recursive: true })
		.map((file) => `${dir}/${file.replaceAll("\\", "/")}`)
		.filter(
			(file) =>
				file.endsWith(".sp") &&
				!file.includes("/legacy/") &&
				!file.includes(DEV_TOOL)
		)
		.map((file) => ({ file, text: readFileSync(join(GAME, file), "utf8") }))
);
const found = (wrong: RegExp) =>
	sources.flatMap(({ file, text }) =>
		[...text.matchAll(wrong)].map(([call]) => `${file}: ${call}`)
	);
const pluginOf = (file: string) =>
	file.slice(SCRIPTING.length + 1).replace(AFTER_PLUGIN, "");
/** The titan plugins with this text in one of their files. */
const pluginsWith = (text: string) =>
	new Set(
		sources
			.filter((s) => s.file.startsWith(SCRIPTING) && s.text.includes(text))
			.map((s) => pluginOf(s.file))
	);

describe("answers of chat commands", () => {
	test("no answer carries colour codes to a console", () => {
		expect('ReplyToCommand(client, "%sDone.", TITAN_CHAT_TAG);').toMatch(
			COLOURED_REPLY
		);
		expect(sources.length).toBeGreaterThan(500);
		expect(found(COLOURED_REPLY)).toEqual([]);
	});

	test("no chat text ends in a colour code", () => {
		expect('PrintToChat(client, "%d%%\\x07FFFFFF", n);').toMatch(
			ENDS_IN_COLOUR
		);
		expect(found(ENDS_IN_COLOUR)).toEqual([]);
	});

	test("a command that looks for a player can say that nobody has that name", () => {
		const loaded = pluginsWith('LoadTranslations("common.phrases")');
		const missing = [...pluginsWith("FindTarget(")].filter(
			(plugin) => !loaded.has(plugin)
		);
		expect(missing).toEqual([]);
	});
});
