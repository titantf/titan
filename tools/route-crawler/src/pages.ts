/**
 * Page routes of apps/web, read from the code (a git ref, ./source.ts):
 * every `page.tsx` under `src/app`, route groups `(x)` dropped, dynamic
 * segments kept as `[name]`. Pages gated out of production (the dev-only
 * `*-preview` routes and the pages held until launch) are marked, so their
 * 404 counts as expected; so are the pages in {@link GATED_PAGES}, whose 404
 * is by design for a visitor without the right session or query.
 */
import type { CodeSource } from "./source";

export interface PageRoute {
	/** Repo-relative path of the page.tsx. */
	file: string;
	/** Why a 404 is by design here (see {@link GATED_PAGES}), if it is. */
	gate?: PageGate;
	/** Route group of the page ("site", "admin", "status", ...), or "" at the root. */
	group: string;
	/** Dynamic segment names in order (`/u/[steamId]` → ["steamId"]). */
	params: string[];
	/** Answers 404 in production on purpose (the NODE_ENV gate). */
	prodGated: boolean;
	/** URL pattern, e.g. `/u/[steamId]`. */
	route: string;
}

/**
 * `staff`: an editor or admin page that answers notFound() unless the viewer
 * may use it (a 404 for everyone else, signed out included). `query`: a page
 * for a machine caller that answers notFound() without its request query.
 */
export type PageGateKind = "query" | "staff";

export interface PageGate {
	kind: PageGateKind;
	/** The code line that gates it (apps/web/src/app/...:line). */
	line: string;
}

/**
 * Pages whose 404 is by design, with the line that answers it. Their links
 * must be gated the same way: a crawled page linking to one is a failure
 * (`linked-gated-page`, crawl.ts).
 */
export const GATED_PAGES: Record<string, PageGate> = {
	"/blog/[id]/edit": {
		kind: "staff",
		line: "(site)/blog/[id]/edit/page.tsx:20 (canEdit)",
	},
	"/blog/new": { kind: "staff", line: "(site)/blog/new/page.tsx:13 (canEdit)" },
	"/forum/tags": {
		kind: "staff",
		line: "(site)/forum/tags/page.tsx:16 (admin role)",
	},
	"/patches/[number]/edit": {
		kind: "staff",
		line: "(site)/patches/[number]/edit/page.tsx:20 (canEdit)",
	},
	"/patches/new": {
		kind: "staff",
		line: "(site)/patches/new/page.tsx:15 (canEdit)",
	},
	"/render/worn": {
		kind: "query",
		line: "(render)/render/worn/page.tsx:56 (render worker's ?manifest&look)",
	},
};

const GROUP = /^\((.+)\)$/;
const DYNAMIC = /^\[(.+)\]$/;
const PROD_GATE =
	/if\s*\(\s*process\.env\.NODE_ENV\s*===\s*["']production["']\s*\)\s*\{\s*notFound\(\)/;

/** The route of one page file, relative to the app dir. */
export function routeOf(
	relativeFile: string
): Omit<PageRoute, "file" | "gate" | "prodGated"> {
	const parts = relativeFile.split("\\").join("/").split("/").slice(0, -1);
	let group = "";
	const segments: string[] = [];
	const params: string[] = [];
	for (const part of parts) {
		const groupMatch = GROUP.exec(part);
		if (groupMatch) {
			group ||= groupMatch[1] ?? "";
			continue;
		}
		const dynamic = DYNAMIC.exec(part);
		if (dynamic?.[1]) {
			params.push(dynamic[1]);
		}
		segments.push(part);
	}
	return { group, params, route: `/${segments.join("/")}` };
}

export const isProdGated = (source: string) => PROD_GATE.test(source);

/** Every page route under `appDir` (repo-relative) of `source`, sorted by route. */
export function discoverPages(source: CodeSource, appDir: string): PageRoute[] {
	const prefix = `${appDir}/`;
	return source
		.files(appDir)
		.filter((file) => file.endsWith("/page.tsx"))
		.map((file) => {
			const route = routeOf(file.slice(prefix.length));
			const gate = GATED_PAGES[route.route];
			return {
				...route,
				file,
				...(gate ? { gate } : {}),
				prodGated: isProdGated(source.read(file) ?? ""),
			};
		})
		.sort((a, b) => a.route.localeCompare(b.route));
}
