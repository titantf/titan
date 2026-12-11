import { describe, expect, test } from "bun:test";
import { deepEquals } from "bun";

import { hasHudBase, NO_BASE_REASON, testBase } from "../../test/base";
import { conditionHolds } from "./merge";
import { findPath, findValue, rootBlock } from "./model";
import { parseVdf } from "./parse";
import { resolveFile } from "./resolve";
import { VdfSyntaxError } from "./tokens";
import { writeVdf } from "./write";

const UNCLOSED_STRING = /Unclosed string/u;
const NO_QUOTE = /no way to quote/u;

const SAMPLE = `// a comment at the top
#base "other.res"
#include "extra.res"
"Resource/UI/Sample.res"
{
	Unquoted		{ "xpos" 10 }
	"Label" [$WIN32]
	{
		"xpos"		"c-50"	[$WIN32]
		"xpos"		"32"	[$X360]
		"labelText"	"%Health%" // trailing comment
		"image"		"replay\\thumbnails\\cross"
		"dup"		"1"
		"dup"		"2"
		if_mvm
		{
			"xpos"	"r10"
		}
	}
}
`;

describe("parseVdf", () => {
	const doc = parseVdf(SAMPLE);
	const root = rootBlock(doc);

	test("reads directives in order", () => {
		expect(doc.directives).toEqual([
			{ kind: "base", path: "other.res" },
			{ kind: "include", path: "extra.res" },
		]);
	});

	test("keeps quoted and bare tokens, duplicates and their order", () => {
		const label = findPath(root.value, ["Label"]);
		expect(label?.map((pair) => pair.key)).toEqual([
			"xpos",
			"xpos",
			"labelText",
			"image",
			"dup",
			"dup",
			"if_mvm",
		]);
		expect(findValue(findPath(root.value, ["Unquoted"]) ?? [], "xpos")).toBe(
			"10"
		);
	});

	test("puts conditions on values and on block keys", () => {
		const [, label] = root.value;
		expect(label?.condition).toBe("$WIN32");
		const xpos = findPath(root.value, ["Label"])?.slice(0, 2);
		expect(xpos).toEqual([
			{ condition: "$WIN32", key: "xpos", value: "c-50" },
			{ condition: "$X360", key: "xpos", value: "32" },
		]);
	});

	test("leaves backslashes alone without escapes", () => {
		expect(findValue(findPath(root.value, ["Label"]) ?? [], "image")).toBe(
			"replay\\thumbnails\\cross"
		);
	});

	test("decodes escapes when asked", () => {
		const escaped = parseVdf('"a" { "b" "say \\"hi\\"\\n" }', {
			escapes: true,
		});
		expect(findValue(rootBlock(escaped).value, "b")).toBe('say "hi"\n');
	});

	test("reports the line of a syntax error", () => {
		expect(() => parseVdf('"a"\n{\n"b" "c"\n')).toThrow(VdfSyntaxError);
		expect(() => parseVdf('"a" { "b" "unclosed }')).toThrow(UNCLOSED_STRING);
	});

	test("reads a file made only of #base lines", () => {
		const only = parseVdf('#base "a.res"\n#base "b.res"\n');
		expect(only.pairs).toEqual([]);
		expect(only.directives).toHaveLength(2);
	});
});

describe("writeVdf", () => {
	test("round trips the sample", () => {
		const doc = parseVdf(SAMPLE);
		expect(parseVdf(writeVdf(doc))).toEqual(doc);
	});

	test("round trips quotes and newlines with escapes", () => {
		const doc = {
			directives: [],
			pairs: [{ key: "a", value: [{ key: "b\\c", value: 'x "y"\n\tz' }] }],
		};
		const text = writeVdf(doc, { escapes: true });
		expect(parseVdf(text, { escapes: true })).toEqual(doc);
	});

	test("refuses a quote it cannot write without escapes", () => {
		const doc = { directives: [], pairs: [{ key: "a", value: '"' }] };
		expect(() => writeVdf(doc)).toThrow(NO_QUOTE);
	});
});

describe("conditions", () => {
	test("evaluates tags, negation, and, or", () => {
		expect(conditionHolds("$WIN32", "windows")).toBe(true);
		expect(conditionHolds("$WIN32", "linux")).toBe(true);
		expect(conditionHolds("$X360", "windows")).toBe(false);
		expect(conditionHolds("!$X360", "windows")).toBe(true);
		expect(conditionHolds("$WIN32 && !$POSIX", "linux")).toBe(false);
		expect(conditionHolds("$OSX || $LINUX", "linux")).toBe(true);
	});
});

describe("resolveFile", () => {
	const files: Record<string, string> = {
		"custom/a.res": `#base "deeper.res"\n"A"\n{\n\t"Panel"\n\t{\n\t\t"xpos" "2"\n\t\t"ypos" "2"\n\t\t"wide" "5" [$X360]\n\t}\n\t"Other" { "tall" "3" }\n}\n`,
		"custom/deeper.res": `"A"\n{\n\t"Panel"\n\t{\n\t\t"ypos" "9"\n\t\t"tall" "9"\n\t}\n}\n`,
		"resource/ui/a.res": `#base "../../custom/a.res"\n#base "missing.res"\n"A"\n{\n\t"Panel"\n\t{\n\t\t"xpos" "1"\n\t}\n}\n`,
	};

	test("merges #base files with the file's own keys winning", () => {
		const resolved = resolveFile("resource/ui/a.res", (path) => files[path]);
		const panel = findPath(resolved.pairs, ["Panel"]) ?? [];
		expect(findValue(panel, "xpos")).toBe("1");
		expect(findValue(panel, "ypos")).toBe("2");
		expect(findValue(panel, "tall")).toBe("9");
		expect(findValue(panel, "wide")).toBeUndefined();
		expect(findValue(findPath(resolved.pairs, ["Other"]) ?? [], "tall")).toBe(
			"3"
		);
		expect(resolved.missing).toEqual(["resource/ui/missing.res"]);
		expect(resolved.loaded).toEqual([
			"resource/ui/a.res",
			"custom/a.res",
			"custom/deeper.res",
		]);
	});
});

describe.skipIf(!hasHudBase)(`TF2's own files (${NO_BASE_REASON})`, () => {
	const base = hasHudBase ? testBase() : undefined;
	const hudFiles = (base?.paths() ?? []).filter(
		(path) =>
			(path.startsWith("resource/ui/") && path.endsWith(".res")) ||
			path === "scripts/hudlayout.res" ||
			path === "resource/clientscheme.res" ||
			path === "scripts/hudanimations_manifest.txt"
	);

	test("finds the HUD files", () => {
		expect(hudFiles.length).toBeGreaterThan(500);
	});

	test("round trips every resource/ui file, hudlayout and clientscheme", () => {
		const failures: string[] = [];
		for (const path of hudFiles) {
			const text = base?.read(path) ?? "";
			try {
				const doc = parseVdf(text);
				const again = parseVdf(writeVdf(doc));
				if (!deepEquals(again, doc, true)) {
					failures.push(`${path}: changed on round trip`);
				}
			} catch (error) {
				failures.push(
					`${path}: ${error instanceof Error ? error.message : error}`
				);
			}
		}
		expect(failures).toEqual([]);
	});
});
