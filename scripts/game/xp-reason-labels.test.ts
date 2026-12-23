// The XP hint names what a player got XP for. A plugin sends a short internal reason through
// TitanEconomy_AwardXP and titan-economy/pure.sp holds the words for it. Charged robots sent two
// reasons without words and players read "giantAssist +2" (titantf/titan#1544). This finds every
// reason in the plugins' source, also those handed on by a helper with a `const char[] reason`
// parameter, and fails for one without words. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const SOURCE = /\.(?:sp|inc)$/u;
const LINE_COMMENT = /^\s*\/\/.*$/gmu;
const FUNCTION_HEAD = /^(?:[\w:[\]]+ )+(\w+)\(([^)]*)\)\s*$/gmu;
const REASON_PARAMETER = /const char\[\] reason$/u;
const LAST_ARGUMENT = /(?:^|,)\s*([^,]+?)\s*$/u;
const LITERAL = /^"([^"]+)"$/u;
const LABEL_TABLE =
	/static const char g_sReasonLabels\[\]\[\]\[\] =\n\{\n([\s\S]*?)\n\};/u;
const LABEL_ROW = /^\t\{ "([^"]+)", "([^"]+)" \},?$/gmu;

const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return walk(path);
		}
		return SOURCE.test(name) ? [path] : [];
	});

interface Source {
	file: string;
	plugin: string;
	text: string;
}

const sources: Source[] = walk(SCRIPTING).map((path) => {
	const file = relative(SCRIPTING, path).replaceAll("\\", "/");
	return {
		file,
		plugin: file.split("/")[0]?.replace(SOURCE, "") ?? file,
		text: readFileSync(path, "utf8").replace(LINE_COMMENT, ""),
	};
});

/** The function whose body holds `at`, when it takes the reason as its last parameter. */
const wrapperAt = (text: string, at: number): string | null => {
	const head = [...text.slice(0, at).matchAll(FUNCTION_HEAD)].at(-1);
	return head && REASON_PARAMETER.test(head[2] ?? "")
		? (head[1] ?? null)
		: null;
};

/** Every reason that reaches `name`, by the file that sends it; unreadable ones in `unknown`. */
const collect = (
	name: string,
	from: Source[],
	reasons: Map<string, string>,
	unknown: string[],
	seen: Set<string>
) => {
	const call = new RegExp(`^\\t[^\\n]*\\b${name}\\(([^;]*)\\);`, "gmu");
	for (const source of from) {
		for (const match of source.text.matchAll(call)) {
			const last = LAST_ARGUMENT.exec(match[1] ?? "")?.[1] ?? "";
			const literal = LITERAL.exec(last)?.[1];
			if (literal) {
				reasons.set(literal, source.file);
				continue;
			}
			const wrapper = wrapperAt(source.text, match.index);
			if (last !== "reason" || !wrapper) {
				unknown.push(`${source.file}: ${match[0].trim()}`);
				continue;
			}
			const key = `${source.plugin}/${wrapper}`;
			if (!seen.has(key)) {
				seen.add(key);
				const own = sources.filter((other) => other.plugin === source.plugin);
				collect(wrapper, own, reasons, unknown, seen);
			}
		}
	}
};

describe("XP hint labels (#1544)", () => {
	const reasons = new Map<string, string>();
	const unknown: string[] = [];
	collect("TitanEconomy_AwardXP", sources, reasons, unknown, new Set());
	const pure = readFileSync(join(SCRIPTING, "titan-economy/pure.sp"), "utf8");
	const table = LABEL_TABLE.exec(pure)?.[1] ?? "";
	const labels = new Map(
		[...table.matchAll(LABEL_ROW)].map((row) => [row[1] ?? "", row[2] ?? ""])
	);

	test("the search finds the reasons, also those sent through a helper", () => {
		for (const reason of ["revive", "giantKill", "giantAssist", "tribute"]) {
			expect([...reasons.keys()]).toContain(reason);
		}
		expect(unknown).toEqual([]);
	});

	test("every reason a plugin sends has words for the player", () => {
		const missing = [...reasons]
			.filter(([reason]) => !labels.has(reason))
			.map(([reason, file]) => `${reason} (${file})`);
		expect(missing).toEqual([]);
	});

	test("no label is an internal name, and a reason without one reads Bonus", () => {
		for (const [reason, label] of labels) {
			expect(label).not.toBe(reason);
			expect(label[0]).toBe(label[0]?.toUpperCase());
		}
		expect(pure).toContain('strcopy(label, maxlen, "Bonus");');
	});
});
