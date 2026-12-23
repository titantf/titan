// The Machine Attacks subtitles (game/custom/mvm/maps_translation) as translationhook shows them.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const SUBTITLES = join(GAME, "custom/mvm/maps_translation");
const TEXT = /^\s*"[^"]+"\s+"(?<text>[^"]+)"/gmu;
// The one escape translationhook turns into a line break.
const LINE_BREAK = /\\n/gu;
// A HudMsg holds 255 bytes: 34 of settings, the text, its end byte.
const HUD_TEXT_BYTES = 220;

describe("Machine Attacks subtitles (translationhook)", () => {
	test("a \\n in a file is a line break on screen and a space in chat", () => {
		const source = readFileSync(
			join(GAME, "server/plugins/translationhook.sp"),
			"utf8"
		);
		const chat = source.indexOf("MRESReturn OnAcceptInput(");
		expect(chat).toBeGreaterThan(-1);
		expect(source.slice(0, chat)).toContain(
			String.raw`ReplaceString(text, sizeof(text), "\\n", "\n");`
		);
		expect(source.slice(chat)).toContain(
			String.raw`ReplaceString(text, sizeof(text), "\n", " ");`
		);
	});

	test("no line has another escape or is too long for one HUD message", () => {
		for (const file of readdirSync(SUBTITLES)) {
			const lines = [
				...readFileSync(join(SUBTITLES, file), "utf8").matchAll(TEXT),
			];
			expect(lines.length, file).toBeGreaterThan(0);
			for (const line of lines) {
				const shown = (line.groups?.text ?? "").replace(LINE_BREAK, "\n");
				expect(shown, `${file}: ${line[0]}`).not.toContain("\\");
				expect(Buffer.byteLength(shown), line[0]).toBeLessThanOrEqual(
					HUD_TEXT_BYTES
				);
			}
		}
	});

	// titantf/titan#1453: a map shows a line two or three times, and chat printed each one.
	test("a repeated map line is in chat once", () => {
		const source = readFileSync(
			join(GAME, "server/plugins/translationhook.sp"),
			"utf8"
		);
		expect(source).toContain("!ShownJustNow(text)");
	});

	test("the buff flag fires the game's own pickup output by its exact name", () => {
		const intel = readFileSync(
			join(GAME, "tf/addons/sourcemod/scripting/titan-mvm/ma-intel.sp"),
			"utf8"
		);
		expect(intel).toContain('FireEntityOutput(flag, "OnPickUp", client);');
		expect(intel).not.toContain('FireEntityOutput(flag, "OnPickup",');
	});
});
