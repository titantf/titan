// The running server's source of the TF2 asset pipeline's JSON files, built
// once from the server's own configuration (json-source.ts explains why there
// are two ways to read them).
//
//   TF2_CATALOG_DIR   a local folder with the files (development, tests)
//   TF2_CATALOG_URL   the base URL that serves them; unset, the web origin's
//                     /assets/tf, where nginx serves the folder in production

import { ENV } from "../../../env.server";
import type { Tf2JsonSource } from "./json-source";
import { createTf2JsonSource } from "./json-source";

/** Where the web origin serves the folder (DEFAULT_ASSET_BASE of @hype/tf-stage). */
export const TF2_ASSET_PATH = "/assets/tf";

function defaultBaseUrl(): string {
	const { origin } = new URL(ENV.PUBLIC_SITE_URL ?? ENV.BETTER_AUTH_URL);
	return `${origin}${TF2_ASSET_PATH}`;
}

let source: Tf2JsonSource | undefined;

/** The server's one TF2 file source; every TF2 service reads through it. */
export function tf2JsonSource(): Tf2JsonSource {
	source ??= createTf2JsonSource({
		baseUrl: ENV.TF2_CATALOG_URL ?? defaultBaseUrl(),
		dir: ENV.TF2_CATALOG_DIR || undefined,
	});
	return source;
}
