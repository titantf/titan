/// <reference types="bun" />
// Hygiene (webperf-public-reads-uncached): a server page that reads a public,
// cacheable API endpoint (`PUBLIC_READS` in @hype/contracts/public-reads)
// must use apiGetPublic / apiGetPublicOrNull / apiGetPublicForPage, which
// share one response through Next's data cache. apiGet / apiGetOrNull /
// apiGetForPage forward cookies and are no-store: one API call per render.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { findPublicRead } from "@hype/contracts/public-reads";

const SRC = join(import.meta.dir, "..");

/** Staff views that must show an edit at once (no shared cache). */
const ALLOWED: Record<string, string> = {
	"app/(admin)/admin/alerts/page.tsx /api/admin/alerts":
		"the alert editor reads its own fresh copy after saving",
	"app/(site)/forum/tags/page.tsx /api/forum/categories":
		"the tag manager (staff) must list a tag right after creating it",
};

const CALL_RE =
	/\b(?<fn>apiGet|apiGetOrNull|apiGetForPage)\s*(?:<[\s\S]*?>)?\(\s*(?<quote>["`])(?<path>[^"`]*)\2/gu;
const TEMPLATE_PART_RE = /\$\{[^}]*\}/gu;
const SOURCE_FILE_RE = /\.tsx?$/u;

function* sourceFiles(dir: string): Generator<string> {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			yield* sourceFiles(path);
		} else if (SOURCE_FILE_RE.test(name) && !name.endsWith(".test.ts")) {
			yield path;
		}
	}
}

/** `apiGet*` calls whose literal path is a registered public read. */
function uncachedPublicReads(source: string): string[] {
	const found: string[] = [];
	for (const match of source.matchAll(CALL_RE)) {
		const path = (match[3] ?? "").replace(TEMPLATE_PART_RE, "x");
		if (findPublicRead(path)) {
			found.push(`${match[1]}(${match[3]})`);
		}
	}
	return found;
}

describe("public API reads go through the data cache", () => {
	test("the detector sees literal and template paths, generics included", () => {
		expect(
			uncachedPublicReads(
				[
					'apiGetForPage<Items<A>>(\n\t"/api/market/listings")',
					// biome-ignore lint/complexity/noUnnecessaryTemplateExpression: builds a literal ${ without tripping noTemplateCurlyInString
					`apiGet(\`/api/stats/worldmap?range=${"$"}{n}\`)`,
					'apiGet("/api/core/viewer")',
				].join("\n")
			)
		).toEqual([
			"apiGetForPage(/api/market/listings)",
			// biome-ignore lint/complexity/noUnnecessaryTemplateExpression: builds a literal ${ without tripping noTemplateCurlyInString
			`apiGet(/api/stats/worldmap?range=${"$"}{n})`,
		]);
	});

	test("no page reads a PUBLIC_READS endpoint with apiGet / apiGetOrNull / apiGetForPage", () => {
		const offenders: string[] = [];
		for (const file of sourceFiles(SRC)) {
			const rel = relative(SRC, file).replaceAll("\\", "/");
			for (const call of uncachedPublicReads(readFileSync(file, "utf8"))) {
				const path = call.slice(call.indexOf("(") + 1, -1);
				if (!ALLOWED[`${rel} ${path}`]) {
					offenders.push(`${rel}: ${call}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});
