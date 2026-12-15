import { ENV } from "@/env";

const TRAILING_SLASH_RE = /\/$/;
const LEADING_SLASH_RE = /^\//;
/** `.env.schema` default; only used if the value is missing entirely. */
const DEFAULT_DOCS_APP_URL = "http://localhost:4000";

/**
 * Home of the docs (rules, terms, privacy policy, formatting help, guides,
 * FAQ). They are pages of this site (src/app/(site)/docs), in the site's own
 * shell, so every docs link is a path here and opens without a page load.
 */
export const DOCS_URL = "/docs";

/** A docs page, e.g. `docsUrl("help/downloads#titan-content")`. */
export const docsUrl = (path: string): string =>
	`${DOCS_URL}/${path.replace(LEADING_SLASH_RE, "")}`;

/** Normalised origin (no trailing slash); never throws on a missing value. */
export const docsBaseUrl = (raw: string | undefined | null): string =>
	(raw || DEFAULT_DOCS_APP_URL).replace(TRAILING_SLASH_RE, "");

/**
 * The API reference (one page per route, generated from the API's OpenAPI
 * description) is the one part of the docs still served by the docs app
 * (apps/fumadocs) on its own origin, NEXT_PUBLIC_DOCS_URL.
 *
 * This module is client-reachable and read at module load (nav config), where
 * varlock's `ENV` proxy is still empty under `next dev`. Next inlines
 * `process.env.NEXT_PUBLIC_*` in both dev and production builds, so it is
 * read first (exception to the `ENV`-only rule for public build-time values).
 */
export const API_REFERENCE_URL = `${docsBaseUrl(readDocsAppUrl())}/docs/api`;

function readDocsAppUrl(): string | undefined {
	if (process.env.NEXT_PUBLIC_DOCS_URL) {
		return process.env.NEXT_PUBLIC_DOCS_URL;
	}
	try {
		return ENV.NEXT_PUBLIC_DOCS_URL;
	} catch {
		// varlock not initialised (tests, early client module evaluation)
	}
}
