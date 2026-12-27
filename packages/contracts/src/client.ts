/**
 * Client identification and compatibility (see apps/fumadocs `api/index.mdx` →
 * "Compatibility").
 *
 * Store-distributed clients (the Expo app, the browser extension) stay
 * installed long after a deploy, so the API is additive-only: renamed or
 * removed fields/routes keep an alias for a deprecation window. Every request
 * from those clients carries `X-Hype-Client: <app>/<semver>`, and they read
 * `GET /api/client-versions` on start to tell the user to upgrade once their
 * build is below the supported minimum.
 */

export const CLIENT_HEADER = "X-Hype-Client";

/**
 * Sent by the website's server with the reads of a page it renders for a
 * visitor. Cookies on the answer do not reach the visitor's browser, so the
 * API does not renew the sign-in on them (server lib/session-renewal.ts).
 */
export const PAGE_RENDER_HEADER = "X-Titan-Render";

export const CLIENT_APPS = ["native", "extension"] as const;
export type ClientApp = (typeof CLIENT_APPS)[number];

/**
 * Oldest build of each client the API still serves correctly. Raise a value
 * only after the deprecation window for a breaking change has passed.
 */
export const MIN_CLIENT_VERSIONS: Readonly<Record<ClientApp, string>> = {
	extension: "0.1.0",
	native: "1.0.0",
};

/** `GET /api/client-versions` response. */
export interface ClientVersionsResponse {
	minimum: Record<ClientApp, string>;
}

export interface ClientId {
	app: ClientApp;
	version: string;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.+-]*)?$/;

const isClientApp = (value: string): value is ClientApp =>
	(CLIENT_APPS as readonly string[]).includes(value);

/** `native/1.2.3` — the `X-Hype-Client` value for a build. */
export const clientHeaderValue = (app: ClientApp, version: string): string =>
	`${app}/${version}`;

/** Parse an `X-Hype-Client` value; null for unknown apps or non-semver versions. */
export function parseClientHeader(
	value: string | null | undefined
): ClientId | null {
	if (!value) {
		return null;
	}
	const slash = value.indexOf("/");
	if (slash <= 0) {
		return null;
	}
	const app = value.slice(0, slash).trim();
	const version = value.slice(slash + 1).trim();
	if (!(isClientApp(app) && SEMVER_RE.test(version))) {
		return null;
	}
	return { app, version };
}

function core(version: string): [number, number, number] | null {
	const match = SEMVER_RE.exec(version.trim());
	if (!match) {
		return null;
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Compare the `major.minor.patch` core of two versions (pre-release and build
 * suffixes are ignored). Returns -1, 0 or 1; null when either is not semver.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
	const left = core(a);
	const right = core(b);
	if (!(left && right)) {
		return null;
	}
	const diff = left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
	if (diff === 0) {
		return 0;
	}
	return diff < 0 ? -1 : 1;
}

/**
 * True when `version` is below the minimum for `app`. Unknown or malformed
 * versions are never reported as outdated (do not lock users out on a typo).
 */
export function isClientOutdated(
	app: ClientApp,
	version: string,
	minimum: Partial<Record<ClientApp, string>> = MIN_CLIENT_VERSIONS
): boolean {
	const min = minimum[app];
	if (!min) {
		return false;
	}
	return compareVersions(version, min) === -1;
}
