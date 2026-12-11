// Route manifest: every `src/app/**/page.tsx`, with route groups stripped and
// dynamic segments resolved from the demo seed's ids (`seed-ids.json`,
// written by `bun run db:seed:demo --ids-out`).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { APP_DIR, SEED_IDS_FILE } from "./env";

export type Role = "signed-out" | "user" | "admin";

/** Who may see a page (drives the expected status per role). */
export type Access =
	/** Anyone. */
	| "public"
	/** Signed-in users; signed out → /login redirect or the sign-in prompt. */
	| "user"
	/** Staff console (mod+): signed out → /login, user → 404. */
	| "staff"
	/** Root only (admin → 404). */
	| "root"
	/** Staff-only editor pages outside /admin: user → 404 (or 403 page). */
	| "editor"
	/** Owned resources (ticket, invoice, sponsored server): owner + staff. */
	| "owner"
	/** Forwards to another page (any non-error outcome). */
	| "redirect";

export interface RouteEntry {
	access: Access;
	/** Concrete URL path to visit. */
	path: string;
	/** Route pattern relative to src/app without groups, e.g. `/forum/thread/[id]`. */
	pattern: string;
	/** Status pages (banned/maintenance/…) are rendered standalone. */
	standalone: boolean;
	/** Dynamic segment(s) could not be resolved from the seed ids. */
	unresolved: boolean;
}

export interface SeedIds {
	people: {
		id: string;
		key: string;
		name: string;
		role: string;
		steamId: string;
	}[];
	routes: Record<string, string>;
}

export function loadSeedIds(): SeedIds {
	return JSON.parse(readFileSync(SEED_IDS_FILE, "utf8")) as SeedIds;
}

function findPages(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			findPages(full, out);
		} else if (name === "page.tsx") {
			out.push(full);
		}
	}
	return out;
}

/** `(site)/forum/thread/[id]/page.tsx` → `/forum/thread/[id]`. */
export function patternOf(file: string): string {
	const segments = relative(APP_DIR, file)
		.split(sep)
		.slice(0, -1)
		.filter((s) => !(s.startsWith("(") && s.endsWith(")")));
	return `/${segments.join("/")}`;
}

const EDITOR_PATTERNS = [
	/^\/blog\/new$/u,
	/^\/blog\/\[id\]\/edit$/u,
	/^\/patches\/new$/u,
	/^\/patches\/\[number\]\/edit$/u,
	/^\/calendar\/new$/u,
	/^\/calendar\/\[id\]\/edit$/u,
	/^\/help\/article\/\[number\]\/edit$/u,
];
const OWNER_PATTERNS = [
	/^\/tickets\/\[number\]$/u,
	/^\/startups\/invoices\//u,
	/^\/startups\/servers\/\[number\]$/u,
	/^\/events\/\[id\]\/edit$/u,
	/^\/votes\/\[id\]\/edit$/u,
	/^\/workshop\/\[id\]\/edit$/u,
	/^\/workshop\/collections\/\[id\]\/edit$/u,
	/^\/forum\/thread\/\[id\]\/edit$/u,
];

/**
 * Root-only admin pages: `requireAdminRole("root")` / `<AdminShell minRole="root">`
 * in the page, or a page whose staff API is root-only (sponsored servers and
 * invoices) and 404s through `StaffDenied` for an admin.
 */
const ROOT_GATE_RE =
	/requireAdminRole\(\s*["'`]root["'`]|minRole=["'`]root["'`]/u;
const ROOT_PATTERNS = [
	/^\/admin\/staff(?:\/|$)/u,
	/^\/admin\/support\/invoices(?:\/|$)/u,
	/^\/admin\/support\/servers(?:\/|$)/u,
];

/** Pages that gate on the session: sign-in prompt or a /login redirect. */
const SIGN_IN_RE = /SignInRequired|redirect\(\s*["'`]\/login/u;
/** Pages outside /admin that 404 below a staff role (e.g. forum tags). */
const STAFF_GATE_RE = /hasRole\([^)]*["'`](?:mod|admin|root)["'`]\)/u;
/** Pages that only forward elsewhere (outcome = wherever they point). */
const REDIRECT_RE = /\b(?:permanentRedirect|redirect)\(\s*["'`]\/(?!login)/u;

function accessOf(pattern: string, source: string): Access {
	if (
		pattern.startsWith("/admin") &&
		(ROOT_PATTERNS.some((re) => re.test(pattern)) || ROOT_GATE_RE.test(source))
	) {
		return "root";
	}
	if (pattern.startsWith("/admin")) {
		return "staff";
	}
	if (EDITOR_PATTERNS.some((re) => re.test(pattern))) {
		return "editor";
	}
	if (OWNER_PATTERNS.some((re) => re.test(pattern))) {
		return "owner";
	}
	if (STAFF_GATE_RE.test(source) && source.includes("notFound()")) {
		return "editor";
	}
	if (SIGN_IN_RE.test(source)) {
		return "user";
	}
	if (REDIRECT_RE.test(source)) {
		return "redirect";
	}
	return "public";
}

/** Settings pages are gated by `settings/layout.tsx`. */
function gateSource(file: string): string {
	let source = readFileSync(file, "utf8");
	if (file.includes(`${sep}settings${sep}`)) {
		source += readFileSync(
			join(APP_DIR, "(site)", "settings", "layout.tsx"),
			"utf8"
		);
	}
	return source;
}

export function buildManifest(ids: SeedIds): RouteEntry[] {
	const entries = findPages(APP_DIR).map((file) => {
		const pattern = patternOf(file);
		let unresolved = false;
		// Resolve each `[param]` by the longest pattern prefix that has an id.
		let path = pattern;
		const dynamic = [...pattern.matchAll(/\[(?<param>[^\]]+)\]/gu)];
		for (const match of dynamic) {
			const upTo = pattern.slice(1, (match.index ?? 0) + match[0].length);
			const value = ids.routes[upTo];
			if (value) {
				path = path.replace(match[0], encodeURIComponent(value));
			} else {
				unresolved = true;
			}
		}
		return {
			access: accessOf(pattern, gateSource(file)),
			path: path === "/" ? "/" : path,
			pattern: pattern === "/" ? "/" : pattern,
			standalone: file.includes(`${sep}(status)${sep}`),
			unresolved,
		};
	});
	return entries.sort((a, b) => a.pattern.localeCompare(b.pattern));
}

/** `error` = 5xx or a rendered error boundary; never an expected outcome. */
export type Outcome = "ok" | "login" | "not-found" | "forbidden" | "error";

/** What each role should get for a page with this access level. */
export const EXPECTED: Record<Access, Record<Role, Outcome[]>> = {
	editor: {
		admin: ["ok"],
		"signed-out": ["login", "ok", "not-found", "forbidden"],
		user: ["not-found", "forbidden", "ok"],
	},
	owner: {
		admin: ["ok", "not-found", "forbidden"],
		"signed-out": ["login", "ok", "not-found"],
		user: ["ok"],
	},
	public: { admin: ["ok"], "signed-out": ["ok"], user: ["ok"] },
	redirect: {
		admin: ["ok", "login"],
		"signed-out": ["ok", "login"],
		user: ["ok", "login"],
	},
	root: { admin: ["not-found"], "signed-out": ["login"], user: ["not-found"] },
	staff: { admin: ["ok"], "signed-out": ["login"], user: ["not-found"] },
	user: { admin: ["ok"], "signed-out": ["login", "ok"], user: ["ok"] },
};

/** Filesystem-safe name for screenshots: `/forum/thread/[id]` → `forum__thread__[id]`. */
export const routeSlug = (pattern: string) =>
	pattern === "/" ? "index" : pattern.slice(1).replaceAll("/", "__");
