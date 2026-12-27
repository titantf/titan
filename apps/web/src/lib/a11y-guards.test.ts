/// <reference types="bun" />

/**
 * Static accessibility guards over apps/web/src (the a11y sweep): patterns
 * that compiled and rendered fine but failed WCAG at runtime. Each check names
 * the files that regress. Runtime counterparts: e2e/a11y/a11y.spec.ts.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..");
const SITE_SRC = join(SRC, "../../../packages/site/src");
const UI = join(import.meta.dir, "../../../../packages/ui/src/components");
const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx?$/;

const EXEMPT_TAG = /^(?:input|textarea|Input|Textarea|main|section|p|span)$/;
const CLASS_ATTR = /className=(?:"([^"]*)"|\{[\s\S]*?\}\s)/;
const OUTLINE_NONE = /\boutline-none\b/;
const FOCUS_STYLE = /focus|has-focus/;
const SCRIPT_FOCUS_ONLY = /tabIndex=\{-1\}/;
const SMOOTH_SCROLL = /behavior:\s*["']smooth["']/;
const VH_CAP = /max-h-\[\d+vh\]/;
const ARIA_LIVE = /aria-live=/g;
const LIVE_ROLE = /role="(?:log|status)"/;
const ALERT_ROLE_BEFORE_PROPS = /role="alert"\s*\n\s*\{\.\.\.props\}/;
const ALERT_ROLE_AFTER_SLOT = /data-slot="alert"\s*\n\s*role="alert"/;
const CLASS_TEXT = /"[^"\n]*overflow-x-auto[^"\n]*"/g;
const SCROLLS = /^(?:[\w@-]+:)*overflow-x-auto$/;
const IN_A_ROW = /^(?:[\w@-]+:)*(?:flex|grid)$/;
const RING_ROOM = /^(?:[\w@-]+:)*(?:p|pt|py)-[1-9]/;
const RING_INSIDE = /-outline-offset-2|ring-inset/;
const PAGE_BOTTOM_ROOM =
	/@media \(width < 48rem\) \{\s*:root \{\s*scroll-padding-bottom:/;
/** Rows whose stops draw the ring inside themselves: they need no room. */
const RINGS_INSIDE = [
	"components/site/sub-nav.tsx",
	"components/titles/titles-band.tsx",
];
const STAFF_FOLDER = /\/admin\//;
const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TSX.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
};

/** Source with comments blanked (same length, so offsets stay valid). */
export function stripComments(src: string): string {
	return src.replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, (m, lead) =>
		typeof lead === "string"
			? lead + " ".repeat(m.length - lead.length)
			: " ".repeat(m.length)
	);
}

export interface OpeningTag {
	attrs: string;
	index: number;
	name: string;
}

/** JSX opening tags named `names`, with their raw attribute text. */
export function openingTags(src: string, names: string[]): OpeningTag[] {
	const out: OpeningTag[] = [];
	const re = new RegExp(`<(${names.join("|")})(?=[\\s/>])`, "g");
	for (const m of src.matchAll(re)) {
		const start = (m.index ?? 0) + m[0].length;
		let i = start;
		let depth = 0;
		let quote: string | null = null;
		for (; i < src.length; i += 1) {
			const c = src[i];
			if (quote) {
				if (c === quote && src[i - 1] !== "\\") {
					quote = null;
				}
				continue;
			}
			if (depth === 0 && (c === '"' || c === "'")) {
				quote = c;
			} else if (depth > 0 && (c === '"' || c === "'" || c === "`")) {
				quote = c;
			} else if (c === "{") {
				depth += 1;
			} else if (c === "}") {
				depth -= 1;
			} else if (c === ">" && depth === 0) {
				break;
			}
		}
		out.push({
			attrs: src.slice(start, i),
			index: m.index ?? 0,
			name: m[1] ?? "",
		});
	}
	return out;
}

const lineOf = (src: string, index: number) =>
	src.slice(0, index).split("\n").length;

const files = [...walk(SRC), ...walk(SITE_SRC)].map((path) => ({
	path,
	rel: relative(SRC, path),
	src: stripComments(readFileSync(path, "utf8")),
}));

const NAMED = /aria-label=|aria-labelledby=|\bid=|\{\.\.\./;
const NON_TEXT_INPUT = /type="(?:hidden|checkbox|radio|file|submit|button)"/;

describe("openingTags", () => {
	test("reads attributes across arrow functions and nested JSX", () => {
		const [tag] = openingTags(
			'<Input onChange={(e) => set(e.target.value)} render={<div />} aria-label="X" />',
			["Input"]
		);
		expect(tag?.attrs).toContain('aria-label="X"');
	});
});

describe("a11y guards", () => {
	test("every text field has a name (label, aria-label or id for a <Label>)", () => {
		const hits: string[] = [];
		for (const f of files) {
			for (const t of openingTags(f.src, [
				"Input",
				"Textarea",
				"input",
				"textarea",
				"CommandInput",
			])) {
				if (NON_TEXT_INPUT.test(t.attrs) || NAMED.test(t.attrs)) {
					continue;
				}
				hits.push(`${f.rel}:${lineOf(f.src, t.index)} <${t.name}>`);
			}
		}
		expect(hits).toEqual([]);
	});

	test("outline-none on a focusable element comes with a focus style", () => {
		// Text fields show a caret; <main>/<section>/<p> targets with
		// tabIndex={-1} are focused by script only.
		const exempt = EXEMPT_TAG;
		const hits: string[] = [];
		for (const f of files) {
			for (const t of openingTags(f.src, [
				"button",
				"a",
				"Link",
				"div",
				"input",
				"textarea",
				"main",
				"section",
				"p",
				"span",
				"summary",
			])) {
				const cls = t.attrs.match(CLASS_ATTR);
				const text = cls?.[0] ?? "";
				if (!OUTLINE_NONE.test(text) || FOCUS_STYLE.test(text)) {
					continue;
				}
				if (exempt.test(t.name) || SCRIPT_FOCUS_ONLY.test(t.attrs)) {
					continue;
				}
				hits.push(`${f.rel}:${lineOf(f.src, t.index)} <${t.name}>`);
			}
		}
		expect(hits).toEqual([]);
	});

	test('scrolling honours reduced motion (no hard-coded behavior: "smooth")', () => {
		const hits = files
			.filter((f) => SMOOTH_SCROLL.test(f.src))
			.map((f) => f.rel);
		expect(hits).toEqual([]);
	});

	test("dialogs scroll via the base DialogContent (no per-call vh caps)", () => {
		const base = readFileSync(join(UI, "dialog.tsx"), "utf8");
		const alert = readFileSync(join(UI, "alert-dialog.tsx"), "utf8");
		for (const src of [base, alert]) {
			expect(src).toContain("max-h-[calc(100dvh-2rem)]");
			expect(src).toContain("overflow-y-auto");
		}
		const hits: string[] = [];
		for (const f of files) {
			for (const t of openingTags(f.src, [
				"DialogContent",
				"AlertDialogContent",
			])) {
				if (VH_CAP.test(t.attrs)) {
					hits.push(`${f.rel}:${lineOf(f.src, t.index)}`);
				}
			}
		}
		expect(hits).toEqual([]);
	});

	test("live regions are scoped (aria-live only with role log / status)", () => {
		const hits: string[] = [];
		for (const f of files) {
			for (const m of f.src.matchAll(ARIA_LIVE)) {
				const tagStart = f.src.lastIndexOf("<", m.index);
				const [tag] = openingTags(f.src.slice(tagStart), ["[A-Za-z][\\w.]*"]);
				if (!(tag && LIVE_ROLE.test(tag.attrs))) {
					hits.push(`${f.rel}:${lineOf(f.src, m.index ?? 0)}`);
				}
			}
		}
		expect(hits).toEqual([]);
	});

	test("a row that scrolls sideways has room for the focus ring", () => {
		// `overflow-x-auto` cuts off top and bottom too, and a ring is drawn
		// around its button: without padding only its two sides are left.
		const hits: string[] = [];
		for (const f of files) {
			const rel = f.rel.replaceAll("\\", "/");
			if (RINGS_INSIDE.includes(rel) || STAFF_FOLDER.test(rel)) {
				continue;
			}
			for (const m of f.src.matchAll(CLASS_TEXT)) {
				const names = m[0].slice(1, -1).split(" ");
				const row =
					names.some((name) => SCROLLS.test(name)) &&
					names.some((name) => IN_A_ROW.test(name));
				if (row && !names.some((name) => RING_ROOM.test(name))) {
					hits.push(`${rel}:${lineOf(f.src, m.index ?? 0)}`);
				}
			}
		}
		expect(hits).toEqual([]);
		for (const rel of RINGS_INSIDE) {
			expect(readFileSync(join(SRC, rel), "utf8")).toMatch(RING_INSIDE);
		}
	});

	test("on phones, focus stops above the bar at the bottom", () => {
		const corner = readFileSync(
			join(SRC, "components/site/corner.css"),
			"utf8"
		);
		expect(corner).toMatch(PAGE_BOTTOM_ROOM);
	});

	test("the shared Alert is not an implicit assertive live region", () => {
		const alert = readFileSync(join(UI, "alert.tsx"), "utf8");
		expect(alert).not.toMatch(ALERT_ROLE_BEFORE_PROPS);
		expect(alert).not.toMatch(ALERT_ROLE_AFTER_SLOT);
	});

	test("the shared Button keeps focus when it turns disabled", () => {
		const button = readFileSync(join(UI, "button.tsx"), "utf8");
		expect(button).toContain("focusableWhenDisabled = true");
		expect(button).toContain("aria-disabled:opacity-50");
	});
});
