// What an image was built from: the commit, its build number and when. The
// Dockerfiles write it to build-info.json (write.ts); the API answers it at
// GET /api/version and the web footer shows it. Values come from the build,
// never from a guess: no commit known means `commit: null`, and a commit given
// twice (build arg and `git archive` stamp) must agree.

/** Body of a build-info.json file. */
export interface BuildInfo {
	app: string;
	/** Commits reachable from `commit` (`git rev-list --count`); null if not given. */
	build: number | null;
	builtAt: string;
	commit: string | null;
	committedAt: string | null;
	/** Public origin of the docs app (web only, so the API can find its build). */
	docsUrl: string | null;
	/** GitHub `owner/repo` the commit is on; null if not given (no link shown). */
	source: string | null;
	/** `version` of the app's package.json, if it has one. */
	version: string | null;
}

const SHA_RE = /^[0-9a-f]{40}$/;
const SOURCE_RE = /^[\w.-]+\/[\w.-]+$/;
const BUILD_RE = /^\d{1,9}$/;
const SPACE_RE = /\s+/;
const VERSION_RE = /^[\w.+-]{1,40}$/;
const TRAILING_SLASH_RE = /\/+$/;

/**
 * The `export-subst` stamp (scripts/build-info/commit.txt): `<sha> <date>`
 * after `git archive`, the `$Format` placeholder in a checkout (null).
 */
export function parseStamp(
	text: string
): { commit: string; committedAt: string | null } | null {
	const [commit = "", date = ""] = text.trim().split(SPACE_RE);
	if (!SHA_RE.test(commit)) {
		return null;
	}
	const time = Date.parse(date);
	return {
		commit,
		committedAt: Number.isNaN(time) ? null : new Date(time).toISOString(),
	};
}

export interface BuildInput {
	app: string;
	docsUrl?: string | null;
	/** HYPE_COMMIT, HYPE_BUILD and HYPE_SOURCE (build args). */
	env: Record<string, string | undefined>;
	now: Date;
	/** Contents of commit.txt. */
	stamp: string;
	version: string | null;
}

/** Throws when a value is malformed or the two commit sources disagree. */
export function resolveBuildInfo(input: BuildInput): BuildInfo {
	const { env } = input;
	const given = env.HYPE_COMMIT?.trim().toLowerCase() || null;
	if (given && !SHA_RE.test(given)) {
		throw new Error(`HYPE_COMMIT is not a full commit sha: ${given}`);
	}
	const stamp = parseStamp(input.stamp);
	if (given && stamp && stamp.commit !== given) {
		throw new Error(
			`HYPE_COMMIT ${given} is not the archived commit ${stamp.commit}`
		);
	}
	const build = env.HYPE_BUILD?.trim() || null;
	if (build && !BUILD_RE.test(build)) {
		throw new Error(`HYPE_BUILD is not a number: ${build}`);
	}
	const source = env.HYPE_SOURCE?.trim() || null;
	if (source && !SOURCE_RE.test(source)) {
		throw new Error(`HYPE_SOURCE is not owner/repo: ${source}`);
	}
	const commit = given ?? stamp?.commit ?? null;
	return {
		app: input.app,
		// A build number without its commit would be a guess.
		build: commit && build ? Number(build) : null,
		builtAt: input.now.toISOString(),
		commit,
		committedAt: stamp?.commit === commit ? stamp.committedAt : null,
		docsUrl: input.docsUrl?.trim().replace(TRAILING_SLASH_RE, "") || null,
		source: commit ? source : null,
		version:
			input.version && VERSION_RE.test(input.version) ? input.version : null,
	};
}

/** `NEXT_PUBLIC_BUILD_*` lines for the web build (sourced by its Dockerfile). */
export function publicEnvLines(info: BuildInfo): string {
	const values: Record<string, string> = {
		NEXT_PUBLIC_BUILD_COMMIT: info.commit ?? "",
		NEXT_PUBLIC_BUILD_NUMBER: info.build === null ? "" : String(info.build),
		NEXT_PUBLIC_BUILD_SOURCE: info.source ?? "",
		// ISO 8601 with no spaces: the footer's build time.
		NEXT_PUBLIC_BUILD_TIME: info.builtAt,
		NEXT_PUBLIC_BUILD_VERSION: info.version ?? "",
	};
	// Every value matches a strict pattern above: nothing to quote.
	return Object.entries(values)
		.map(([key, value]) => `export ${key}=${value}\n`)
		.join("");
}
