// Settings of TF2 that a mode plugin changes from its own code and never puts back stay on for the next mode
// (titantf/titan#2781). game/tests/mode-leftovers/settings.txt lists them, and unload_gamemodes.cfg must put back each,
// after the mode plugins are gone. The server test in that folder tries it on TF2. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LINE_RE, lines, play, ROOT, tokens } from "./map-cfg-loader";

const SPACES_RE = /\s+/u;
const rows = readFileSync(
	join(ROOT, "game/tests/mode-leftovers/settings.txt"),
	"utf8"
)
	.split(LINE_RE)
	.filter((line) => line && !line.startsWith("#"))
	.map((line) => {
		const [plugin = "", map = "", , cvar = "", mode = "", tf2 = "", kind = ""] =
			line.trim().split(SPACES_RE);
		return { cvar, kind, map, mode, plugin, tf2 };
	});
const reset = lines("unload_gamemodes.cfg").map((line) => tokens(line.trim()));
const lastUnload = reset.findLastIndex(
	([cmd, , action]) => cmd === "sm" && action === "unload"
);

describe("settings the mode plugins leave behind (#2781)", () => {
	test("the list is read", () => {
		expect(rows.length).toBeGreaterThan(15);
		expect(rows.every((r) => r.kind === "cheat" || r.kind === "normal")).toBe(
			true
		);
		expect(rows.every((r) => r.mode !== r.tf2)).toBe(true);
	});

	for (const { cvar, kind, map, plugin, tf2 } of rows) {
		test(`${cvar} of ${plugin} goes back`, () => {
			expect([...play(map).plugins]).toContain(`disabled/${plugin}`);
			const at = reset.findLastIndex(
				([word, name]) => word === cvar || (word === "sm_cvar" && name === cvar)
			);
			expect(at).toBeGreaterThan(lastUnload);
			const [cmd, first, second] = reset[at] ?? [];
			// TF2 refuses a cheat cvar in a config without sm_cvar
			expect(cmd).toBe(kind === "cheat" ? "sm_cvar" : cvar);
			expect(cmd === "sm_cvar" ? second : first).toBe(tf2);
		});
	}
});
