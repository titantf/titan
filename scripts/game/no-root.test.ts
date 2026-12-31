// Nobody has the root flag (z) on the game servers (#1312), so a command or an access check that asks
// for it is refused to every admin (#1762). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const DIRS = ["tf/addons/sourcemod/scripting", "server/plugins"];
const OVERRIDES = "tf/addons/sourcemod/configs/admin_overrides.cfg";
/** Dev Cmds (#1765): root on purpose, the group titan-owners allows its commands to owners. */
const OWNERS_ONLY = "server/plugins/sm_dev_cmds.sp";
/** Tells an admin that a Dev Cmds command is for owners, so it asks who is one. */
const OWNERS_REFUSAL =
	"tf/addons/sourcemod/scripting/titan-admin/refusal.sp: CheckCommandAccess(client, command, ADMFLAG_ROOT)";
const STAFF_LIST = "docs/game/live-commands/third-party.md";
const OFF = [
	"sm_unload",
	"sm_renew",
	"sm_adm",
	"sm_cheats",
	"sm_pos",
	"sm_prop",
	"e",
	"cv",
];

/** Calls whose flags decide who gets in. A mask such as `ADMFLAG_GENERIC | ADMFLAG_ROOT` in other code is fine. */
const CALLS =
	/\b(RegAdminCmd|CheckCommandAccess|CheckAccess|AddCommandOverride)\s*\(/g;
const DEV_CMD = /^\s*DevCmd\("([^"]+)"/gm;
/** setup-admins.sh reads the Dev Cmds names with this pattern. */
const COMMAND_NAME = /^sm_[a-z]+$/;
const PAREN = /[()]/;
const ROOT_FLAG = /\bADMFLAG_ROOT\b|\bAdmin_Root\b/;
const PLUGIN_SOURCE = /\.(sp|inc)$/;
const OVERRIDE = /^\s*"[^"]+"\s+"[a-z]*"/;
const MENU_OVERRIDE = /^\s*"sm_admin"\s+"o"$/m;
const ROOT_OVERRIDE = /^\s*"[^"]+"\s+"[a-z]*z[a-z]*"/;

/** The text of each access call in `source`, comments left out, with its line. */
function accessCalls(source: string): { line: number; text: string }[] {
	const code = source.replace(
		/("(?:\\.|[^"\\\n])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
		(all, string) => (string ? '""' : all.replace(/[^\n]/g, " "))
	);
	return [...code.matchAll(CALLS)].map((m) => {
		let depth = 0;
		let end = m.index;
		do {
			end = code.slice(end).search(PAREN) + end + 1;
			depth += code[end - 1] === "(" ? 1 : -1;
		} while (depth > 0 && end > m.index && end < code.length);
		return {
			line: code.slice(0, m.index).split("\n").length,
			text: code.slice(m.index, end),
		};
	});
}

const asksForRoot = (text: string) => ROOT_FLAG.test(text);

function sources(dir: string): string[] {
	return readdirSync(join(GAME, dir), { recursive: true, encoding: "utf8" })
		.map((file) => `${dir}/${file.replaceAll("\\", "/")}`)
		.filter((file) => PLUGIN_SOURCE.test(file))
		.filter((file) => !file.includes("/scripting/legacy/"));
}

describe("no command asks for root (#1762)", () => {
	test("commands and access checks in the plugin sources", () => {
		const files = DIRS.flatMap(sources);
		expect(files.length).toBeGreaterThan(100);
		expect(files).toContain(OWNERS_ONLY);
		const checked = files.filter((file) => file !== OWNERS_ONLY);
		const root = checked.flatMap((file) =>
			accessCalls(readFileSync(join(GAME, file), "utf8"))
				.filter(({ text }) => asksForRoot(text))
				.map(({ line, text }) => ({
					at: `${file}:${line}`,
					call: `${file}: ${text}`,
				}))
		);
		// Give the command a flag admins have: cheats (n), config (i), rcon (m) or changemap (g).
		const wrong = root.filter(({ call }) => call !== OWNERS_REFUSAL);
		expect(wrong.map(({ at }) => at)).toEqual([]);
		expect(root.length).toBe(1);
	});

	test("command overrides", () => {
		const lines = readFileSync(join(GAME, OVERRIDES), "utf8").split("\n");
		const overrides = lines.filter((line) => OVERRIDE.test(line));
		expect(overrides.length).toBeGreaterThan(20);
		expect(overrides.filter((line) => ROOT_OVERRIDE.test(line))).toEqual([]);
	});

	test("moderators can open the admin menu: they have `o`, not `b`", () => {
		expect(readFileSync(join(GAME, OVERRIDES), "utf8")).toMatch(MENU_OVERRIDE);
	});

	test("every Dev Cmds command is for owners and is in the staff list (#1765)", () => {
		const source = readFileSync(join(GAME, OWNERS_ONLY), "utf8");
		const names = [...source.matchAll(DEV_CMD)].flatMap((m) => m[1] ?? []);
		expect(names.length).toBeGreaterThan(80);
		expect(names.filter((name) => !COMMAND_NAME.test(name))).toEqual([]);
		for (const off of OFF) {
			expect(names).not.toContain(off);
			expect(source).not.toContain(`RegAdminCmd("${off}"`);
		}
		const list = readFileSync(join(GAME, "..", STAFF_LIST), "utf8");
		const row = (name: string) => `| \`${name}\` | admin | owners |`;
		expect(names.filter((name) => !list.includes(row(name)))).toEqual([]);
	});

	test("the check finds a root flag, also over two lines, and no masks or comments", () => {
		const found = (code: string) =>
			accessCalls(code).filter(({ text }) => asksForRoot(text)).length;
		expect(
			found('RegAdminCmd("sm_a", Command_A, ADMFLAG_ROOT, "A (b)");')
		).toBe(1);
		expect(
			found('if (CheckCommandAccess(client, "sm_a",\n\tADMFLAG_ROOT, true))')
		).toBe(1);
		expect(
			found(
				'RegAdminCmd("sm_a", Command_A, ADMFLAG_CHEATS, "Not ADMFLAG_ROOT");'
			)
		).toBe(0);
		expect(found('// RegAdminCmd("sm_a", Command_A, ADMFLAG_ROOT);')).toBe(0);
		expect(
			found("return (flags & (ADMFLAG_GENERIC | ADMFLAG_ROOT)) != 0;")
		).toBe(0);
	});
});
