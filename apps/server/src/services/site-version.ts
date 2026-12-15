// What titan.tf runs (GET /api/version): this API's own build and the
// builds of the web and docs apps. Each image carries a build-info.json written
// at build time from the real commit (scripts/build-info): the API's next to
// its dist/, the web's and the docs' in their public/ folders. Nothing here asks
// git; an image built without a commit says so with `commit: null`.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

import { SITE_ORIGIN } from "../lib/site";

const SHA_RE = /^[0-9a-f]{40}$/;
const SOURCE_RE = /^[\w.-]+\/[\w.-]+$/;
const ORIGIN_RE = /^https?:\/\/[^\s/]+$/;
const FETCH_TIMEOUT_MS = 3000;
/** The answer is cheap but fetches two other apps: agents polling share one. */
const CACHE_MS = 15_000;

/** A build-info.json as written by scripts/build-info/write.ts. */
const buildFileSchema = z.object({
	build: z.number().int().nonnegative().nullable(),
	builtAt: z.string(),
	commit: z.string().regex(SHA_RE).nullable(),
	committedAt: z.string().nullable(),
	docsUrl: z.string().nullable().optional(),
	source: z.string().regex(SOURCE_RE).nullable(),
	version: z.string().nullable(),
});
type BuildFile = z.infer<typeof buildFileSchema>;

const componentSchema = z.object({
	build: z.number().int().nullable(),
	builtAt: z.string().nullable(),
	commit: z.string().nullable(),
	committedAt: z.string().nullable(),
	/** Why the build could not be read (null when it was). */
	error: z.string().nullable(),
	version: z.string().nullable(),
});
export type SiteComponent = z.infer<typeof componentSchema>;

export const siteVersionSchema = z.object({
	/** Build: the short (7 character) commit sha, as the footer shows it. */
	build: z.string().nullable(),
	/** Commits in the build's history (`git rev-list --count`). */
	buildNumber: z.number().int().nullable(),
	/** When the API image was built (ISO 8601, UTC). */
	builtAt: z.string().nullable(),
	/** Full commit sha the API image was built from. */
	commit: z.string().nullable(),
	committedAt: z.string().nullable(),
	components: z.object({
		docs: componentSchema,
		server: componentSchema,
		web: componentSchema,
	}),
	source: z.string().nullable(),
	/** The commit on GitHub. */
	url: z.string().nullable(),
	/** Site version: the web app's package.json version, as the footer shows it. */
	version: z.string().nullable(),
});
export type SiteVersion = z.infer<typeof siteVersionSchema>;

const failed = (error: string): SiteComponent => ({
	build: null,
	builtAt: null,
	commit: null,
	committedAt: null,
	error,
	version: null,
});

const component = (file: BuildFile): SiteComponent => ({
	build: file.build,
	builtAt: file.builtAt,
	commit: file.commit,
	committedAt: file.committedAt,
	error: file.commit ? null : "built without a commit",
	version: file.version,
});

let own: Promise<BuildFile | null> | null = null;

/** This API's build-info.json (next to dist/, read once: an image never changes). */
function ownBuild(): Promise<BuildFile | null> {
	own ??= readFile(join(process.cwd(), "build-info.json"), "utf8")
		.then((text) => buildFileSchema.parse(JSON.parse(text)))
		.catch(() => null);
	return own;
}

async function fetchBuild(origin: string): Promise<BuildFile | string> {
	try {
		const res = await fetch(`${origin}/build-info.json`, {
			cache: "no-store",
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!res.ok) {
			return `HTTP ${res.status}`;
		}
		const parsed = buildFileSchema.safeParse(await res.json());
		return parsed.success ? parsed.data : "unreadable build-info.json";
	} catch {
		return "unreachable";
	}
}

async function readSiteVersion(): Promise<SiteVersion> {
	const [server, web] = await Promise.all([
		ownBuild(),
		fetchBuild(SITE_ORIGIN),
	]);
	const docsUrl = typeof web === "string" ? null : (web.docsUrl ?? null);
	const docs =
		docsUrl && ORIGIN_RE.test(docsUrl)
			? await fetchBuild(docsUrl)
			: "docs address unknown (web build not read)";
	const commit = server?.commit ?? null;
	const source = commit ? (server?.source ?? null) : null;
	return {
		build: commit ? commit.slice(0, 7) : null,
		buildNumber: commit ? (server?.build ?? null) : null,
		builtAt: server?.builtAt ?? null,
		commit,
		committedAt: server?.committedAt ?? null,
		components: {
			docs: typeof docs === "string" ? failed(docs) : component(docs),
			server: server ? component(server) : failed("no build-info.json"),
			web: typeof web === "string" ? failed(web) : component(web),
		},
		source,
		url:
			commit && source ? `https://github.com/${source}/commit/${commit}` : null,
		// The API has no package version of its own; the site's is the web app's.
		version:
			(typeof web === "string" ? null : web.version) ?? server?.version ?? null,
	};
}

let cached: { at: number; value: Promise<SiteVersion> } | null = null;

export function siteVersion(now = Date.now()): Promise<SiteVersion> {
	if (!cached || now - cached.at > CACHE_MS) {
		cached = { at: now, value: readSiteVersion() };
	}
	return cached.value;
}
