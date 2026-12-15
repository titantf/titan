/// <reference types="bun" />

/**
 * Guards the React Server Components boundary: a server file (no
 * "use client") must not import a plain function/value from a "use client"
 * module — it arrives as a client reference and calling it throws
 * "Attempted to call X() from the server" (was: /novus/missions/[slug] 500).
 * Components (PascalCase) and types are fine; lowercase helpers are not.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "..");
const USE_CLIENT =
	/^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/;
const IMPORT = /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']@\/([^"']+)["']/g;
const TS_FILE = /\.tsx?$/;
const STYLED_FILE = /\.(?:tsx?|css)$/;
const TEST_FILE = /\.test\.tsx?$/;
const AS_ALIAS = /\s+as\s+/;
const LOWERCASE_START = /^[a-z]/;
const TIME_AGO_CALL = /\btimeAgo\(/;
const RELATIVE_TIME_DEF = /export function RelativeTime\b/;
/** `new Date(x).toLocaleString()` / `toLocaleDateString()` with no locale. */
const BARE_DATE_LOCALE = /\.toLocale(?:Date)?String\(\)/;
const DATE_EXPR = /new Date\(/;
/** Hand-built money: `$${(cents / 100).toFixed(2)}`, "SG$…". */
const HAND_MONEY = /\$\$\{[^}]*toFixed\(|`SG\$/;
const SCROLLING_TABS_LIST = /<TabsList\b[^>]*overflow-x-auto/;
/** Any of these makes Chrome drop the site's scrollbar (scrollbars.css). */
const OWN_SCROLLBAR =
	/scrollbar-width:\s*(?:thin|auto)|scrollbar-color:|\bscrollbar-(?:thin|auto|thumb-|track-)/;
const WRAPPER_TRIGGER =
	/(?:Dialog|Popover|Menu)Trigger\s+render=\{\s*<(?:span|div)\b/;
const RENDERS_LINK = /render=\{\s*<(?:Link|a)\b/;
/** The globe's country shapes are fetched from /maps, never bundled. */
const IMPORTS_COUNTRY_SHAPES = /from\s+["'][^"']*countries-110m(?:\.json)?["']/;

const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TS_FILE.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
};

const resolve = (spec: string): string | null => {
	const base = join(SRC, spec);
	for (const candidate of [
		`${base}.ts`,
		`${base}.tsx`,
		join(base, "index.ts"),
		join(base, "index.tsx"),
	]) {
		if (existsSync(candidate)) {
			return candidate;
		}
	}
	return null;
};

const isClient = (file: string) => USE_CLIENT.test(readFileSync(file, "utf8"));

/** `app/` server files (pages, layouts, route handlers) — the RSC entry points. */
const serverFiles = walk(join(SRC, "app")).filter((f) => !isClient(f));

describe("server/client boundary", () => {
	test("server files import no lowercase helpers from 'use client' modules", () => {
		const offenders: string[] = [];
		for (const file of serverFiles) {
			const source = readFileSync(file, "utf8");
			for (const match of source.matchAll(IMPORT)) {
				const [, typeOnly, names = "", spec = ""] = match;
				if (typeOnly) {
					continue;
				}
				const target = resolve(spec);
				if (!(target && isClient(target))) {
					continue;
				}
				for (const raw of names.split(",")) {
					const name = raw.trim();
					if (!name || name.startsWith("type ")) {
						continue;
					}
					const local = name.split(AS_ALIAS)[0] ?? "";
					if (LOWERCASE_START.test(local)) {
						offenders.push(
							`${file.slice(SRC.length + 1)}: ${local} from @/${spec}`
						);
					}
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});

/**
 * `timeAgo()` depends on the clock, so server HTML and the hydrating client
 * disagree ("29 minutes ago" vs "28 minutes ago" → React #418). Client
 * components render it through `<RelativeTime>` (suppressHydrationWarning).
 */
describe("relative timestamps", () => {
	test("client components never render timeAgo() inline", () => {
		// Only site/relative-time.tsx (RelativeTime / useRelativeTime) calls it.
		const offenders = walk(SRC)
			.filter(
				(file) =>
					isClient(file) &&
					!file.endsWith(join("site", "relative-time.tsx")) &&
					TIME_AGO_CALL.test(readFileSync(file, "utf8"))
			)
			.map((file) => file.slice(SRC.length + 1));
		expect(offenders).toEqual([]);
	});

	test("one RelativeTime component", () => {
		const offenders = walk(SRC)
			.filter(
				(file) =>
					!file.endsWith(join("site", "relative-time.tsx")) &&
					RELATIVE_TIME_DEF.test(readFileSync(file, "utf8"))
			)
			.map((file) => file.slice(SRC.length + 1));
		expect(offenders).toEqual([]);
	});
});

/**
 * Accessible triggers: a Dialog/Popover/Menu trigger rendered as a <span>
 * around a button gets aria-expanded/aria-haspopup on a non-interactive
 * element (axe aria-allowed-attr, critical) and nests interactive content;
 * a Button that renders a link must say so with nativeButton={false}.
 */
describe("accessible triggers", () => {
	const AREAS = [
		"events",
		"progression",
		"servers",
		"stats",
		"support",
		"workshop",
	];
	const files = AREAS.flatMap((area) => walk(join(SRC, "components", area)));
	const BUTTON = /<Button\b((?:[^<>]|<[^<>]*>|<[^<>]*<[^<>]*>[^<>]*>)*?)>/g;

	test("popup triggers render as a button, not a span/div wrapper", () => {
		const offenders = files.filter((file) =>
			WRAPPER_TRIGGER.test(readFileSync(file, "utf8"))
		);
		expect(offenders).toEqual([]);
	});

	test("Buttons rendering links pass nativeButton={false}", () => {
		const offenders: string[] = [];
		for (const file of [
			...files,
			join(SRC, "components/inventory/inventory-browser.tsx"),
		]) {
			for (const match of readFileSync(file, "utf8").matchAll(BUTTON)) {
				const attrs = match[1] ?? "";
				if (RENDERS_LINK.test(attrs) && !attrs.includes("nativeButton")) {
					offenders.push(file.slice(SRC.length + 1));
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});

/** Large static data stays out of the JS bundle (the map fetches it). */
describe("client bundle", () => {
	test("no module imports the world map geometry", () => {
		const offenders = walk(SRC)
			.filter((file) => IMPORTS_COUNTRY_SHAPES.test(readFileSync(file, "utf8")))
			.map((file) => file.slice(SRC.length + 1));
		expect(offenders).toEqual([]);
	});
});

/** Formatting goes through lib/format (one locale, one money format). */
describe("formatting", () => {
	const files = walk(SRC);
	const rel = (file: string) => file.slice(SRC.length + 1);

	test("dates use formatDate/formatDateTime, not a bare toLocale*()", () => {
		const offenders: string[] = [];
		for (const file of files) {
			for (const line of readFileSync(file, "utf8").split("\n")) {
				if (BARE_DATE_LOCALE.test(line) && DATE_EXPR.test(line)) {
					offenders.push(`${rel(file)}: ${line.trim()}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("money uses formatCredits/formatMoney, not hand-built strings", () => {
		const offenders = files
			.filter((file) => HAND_MONEY.test(readFileSync(file, "utf8")))
			.map(rel);
		expect(offenders).toEqual([]);
	});

	test("overflowing tab strips use TabsScroller (left overflow stays reachable)", () => {
		const offenders = files
			.filter((file) => SCROLLING_TABS_LIST.test(readFileSync(file, "utf8")))
			.map(rel);
		expect(offenders).toEqual([]);
	});
});

describe("scrollbars", () => {
	test("no box swaps the site's scrollbar for the browser's own", () => {
		const ui = join(SRC, "../../../packages/ui/src");
		const offenders = [SRC, ui]
			.flatMap((root) =>
				readdirSync(root, { encoding: "utf8", recursive: true })
					.filter((name) => STYLED_FILE.test(name) && !TEST_FILE.test(name))
					.filter((name) => !name.endsWith("scrollbars.css"))
					.map((name) => join(root, name))
			)
			.filter((file) => OWN_SCROLLBAR.test(readFileSync(file, "utf8")));
		expect(offenders).toEqual([]);
	});
});
