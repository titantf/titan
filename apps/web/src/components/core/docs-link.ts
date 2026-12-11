import { ENV } from "@/env";

const TRAILING_SLASH_RE = /\/$/u;
const LEADING_SLASH_RE = /^\//u;
/** `.env.schema` default; only used if the value is missing entirely. */
const DEFAULT_DOCS_URL = "http://localhost:4000";

/** Normalised docs origin (no trailing slash); never throws on a missing value. */
export const docsBaseUrl = (raw: string | undefined | null): string =>
	(raw || DEFAULT_DOCS_URL).replace(TRAILING_SLASH_RE, "");

/**
 * Base URL of the docs app (apps/fumadocs), which hosts the rules, terms,
 * privacy policy, formatting help and FAQ. Override with NEXT_PUBLIC_DOCS_URL.
 *
 * This module is client-reachable and read at module load (nav config), where
 * varlock's `ENV` proxy is still empty under `next dev`. Next inlines
 * `process.env.NEXT_PUBLIC_*` in both dev and production builds, so it is
 * read first (exception to the `ENV`-only rule for public build-time values).
 */
export const DOCS_URL = docsBaseUrl(readDocsUrl());

function readDocsUrl(): string | undefined {
	if (process.env.NEXT_PUBLIC_DOCS_URL) {
		return process.env.NEXT_PUBLIC_DOCS_URL;
	}
	try {
		return ENV.NEXT_PUBLIC_DOCS_URL;
	} catch {
		// varlock not initialised (tests, early client module evaluation)
	}
}

export const docsUrl = (path: string) =>
	`${DOCS_URL}/docs/${path.replace(LEADING_SLASH_RE, "")}`;
