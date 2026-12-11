// The file-length rule does not count a plugin's `*_data.sp` files
// (scripts/file-lines/config.ts): they are data tables, such as the voice
// lines of the speak menu. That only holds while they contain nothing but
// table declarations, so a function or any other statement in one fails here
// and belongs in the plugin's other files.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);

const TABLE_LINE = [
	/^\s*(?:\/\/.*)?$/u,
	/^(?:static |const |public |stock )*(?:char|int|float|bool) \w+(?:\[[\w +]*\])+ =\s*$/u,
	/^\s*[{}];?\s*$/u,
	/^\s*"[^"]*",?\s*(?:\/\/.*)?$/u,
	// One number, or a row of them (generated tables such as taunt_data.sp).
	/^\s*(?:-?[\d.]+,\s*)*-?[\d.]+,?\s*(?:\/\/.*)?$/u,
];

const LINE_BREAK = /\r?\n/u;

const otherLines = (source: string): string[] =>
	source
		.split(LINE_BREAK)
		.filter((line) => !TABLE_LINE.some((shape) => shape.test(line)));

describe("plugin data tables", () => {
	const files = [...new Glob("titan-*/*_data.sp").scanSync(SCRIPTING)].sort();

	test("there are data table files to check", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	test.each(files)("%s holds table declarations only", (file) => {
		expect(otherLines(readFileSync(join(SCRIPTING, file), "utf8"))).toEqual([]);
	});

	test("a function is not a table line", () => {
		expect(otherLines('char g_sA[][] =\n{\n\t"a",\n};\n')).toEqual([]);
		expect(otherLines("void Speak_Init()\n{\n}\n")).toEqual([
			"void Speak_Init()",
		]);
	});
});
