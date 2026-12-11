/**
 * The docs site (apps/fumadocs) renders its API reference from a committed
 * copy of /api/openapi.json, so the docs build needs neither a running server
 * nor network access. `bun run openapi:export` rewrites the copy and
 * src/openapi-snapshot.test.ts fails while it is out of date.
 */

import { join } from "node:path";
import type { Hono } from "hono";
import { API_INFO, generateOpenApi } from "./openapi";

export const DOCS_SPEC_FILE = join(
	import.meta.dir,
	"../../../fumadocs/openapi.json"
);

/** The snapshot text: stable key order comes from generateOpenApi itself. */
export const renderDocsSpec = (
	// biome-ignore lint/suspicious/noExplicitAny: any Hono env
	app: Hono<any, any, any>
) => `${JSON.stringify(generateOpenApi(app, API_INFO), null, "\t")}\n`;
