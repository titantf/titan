// No rule that looks for a part of the class of a box around any element
// (#2814): `:not([class~="not-prose"] *)`, `[class*="card"] > *`. Such a test
// counts for the whole `class` attribute, and `*` names nothing. So each time
// any class changes on any box, the browser works out the styles of everything
// inside it again, on every page that loads the sheet. One rule is enough: a
// class put on the box around a chat of 100 lines cost 115 to 145 ms instead
// of 0 on a fast PC.
//
// What to write instead:
// - the class itself: `:not(.not-prose *)`, or a data attribute;
// - a name for what is inside: `[class*="card"] .title`;
// - a custom property set on the box and read inside (site-themes/own.css).
// A part of the class of the element itself (`.a [class*="card"]`) is cheap.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SOURCES = [
	"apps/web/src",
	"apps/desktop/src",
	"packages/site/src",
	"packages/ui/src",
];

const COMMENT = /\/\*[\s\S]*?\*\//g;
const SELECTOR = /[^{};]+(?=\{)/g;
const CLASS_PART = /\[class[~^$*|]?=(?:"[^"]*"|'[^']*'|[^\]]*)\]/g;
const ATTRIBUTE = /\[[^\]]*\]/g;
const INNERMOST = /\(([^()]*)\)/;
const AROUND_MARK = /\s*([+~>])\s*/g;
const BETWEEN = /[\s+~>]/;
/** `*`, only a state (`:hover`), or both. */
const ANY = /^(?:\*|(?=:))(?:::?[\w-]+)*$/;
/** Stands for a test on a part of the class while a selector is taken apart. */
const PART = "§";

/** `list` is one level of a selector, without brackets in it. */
function anyInsidePart(list: string): boolean {
	return list.split(",").some((one) => {
		const plain = one.trim().replace(AROUND_MARK, "$1");
		const at = plain.indexOf(PART);
		const steps = at < 0 ? [] : plain.slice(at).split(BETWEEN);
		return steps.length > 1 && ANY.test(steps.at(-1) ?? "");
	});
}

function looksAtPart(selector: string): boolean {
	let rest = selector.replace(CLASS_PART, PART).replace(ATTRIBUTE, "[]");
	for (;;) {
		const inner = INNERMOST.exec(rest);
		if (!inner) {
			return anyInsidePart(rest);
		}
		const [whole, list = ""] = inner;
		if (anyInsidePart(list)) {
			return true;
		}
		rest = rest.replace(whole, () => (list.includes(PART) ? PART : ""));
	}
}

function costlyRules(css: string): string[] {
	return (css.replace(COMMENT, "").match(SELECTOR) ?? [])
		.map((selector) => selector.trim())
		.filter((selector) => !selector.startsWith("@") && looksAtPart(selector));
}

test("the check tells such a rule from a cheap one", () => {
	for (const costly of [
		'.prose :where(p):not(:where([class~="not-prose"], [class~="not-prose"] *))',
		'h1:where(:not(.light *, [class~="bg-primary"] *))',
		':is(h1, h2):not([class*="-foreground"]:not([class*="muted"]) *)',
		'.card:not(:is([data-slot="card"], .bg-card[class*="rounded"]) *):hover',
		'[class*="card"] > *',
		"[class*='card'] .title :hover",
		"[class~=card] *::before",
	]) {
		expect(costlyRules(`${costly} { top: 0; }`), costly).toEqual([costly]);
	}
	for (const cheap of [
		".prose :where(p):not(:where(.not-prose, .not-prose *))",
		'[class*="card"] .title',
		'[class*="--theme-"]:not(.avatar *, .worn *)::before',
		':root[data-lite] [class*="shadow-lg"]:hover',
		'.sheet :is([data-slot="card"], .bg-card[class*="rounded"]):hover',
		'[data-slot="card"] *',
		'.drawer:not([class*="overflow-auto"])',
		"@media (width > 3rem)",
	]) {
		const rules = costlyRules(`${cheap} { top: calc(1px + 2px); }`);
		expect(rules, cheap).toEqual([]);
	}
});

test("no rule looks for a part of the class of a box around any element", () => {
	const found = SOURCES.flatMap((source) =>
		readdirSync(join(ROOT, source), { encoding: "utf8", recursive: true })
			.filter((name) => name.endsWith(".css"))
			.flatMap((name) => {
				const path = join(ROOT, source, name);
				const file = relative(ROOT, path).replaceAll("\\", "/");
				return costlyRules(readFileSync(path, "utf8")).map(
					(rule) => `${file}: ${rule}`
				);
			})
	);
	// The top of this file says what to write instead.
	expect(found).toEqual([]);
});
