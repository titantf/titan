// The running server's source of the TF2 asset pipeline's JSON files, built
// once from the server's own configuration (json-source.ts explains why there
// are two ways to read them). What the item data job published (published.ts,
// #1404) comes first; the settings below are read while nothing is published
// and for a file that is not part of it.
//
//   TF2_CATALOG_DIR   a local folder with the files (development, tests, and
//                     production, where the asset folder is mounted read-only:
//                     nginx keeps trade-goods.json off the public /assets/tf,
//                     so the URL below cannot read the whole catalog, #1337)
//   TF2_CATALOG_URL   the base URL that serves them; unset, the web origin's
//                     /assets/tf

import { ENV } from "../../../env.server";
import { createTf2JsonSource, type Tf2JsonSource } from "./json-source";
import { publishedFirst, publishedTf2Data } from "./published";

/** Where the web origin serves the folder (DEFAULT_ASSET_BASE of @hype/tf-stage). */
export const TF2_ASSET_PATH = "/assets/tf";

function defaultBaseUrl(): string {
	const { origin } = new URL(ENV.PUBLIC_SITE_URL ?? ENV.BETTER_AUTH_URL);
	return `${origin}${TF2_ASSET_PATH}`;
}

let source: Tf2JsonSource | undefined;

/** The server's one TF2 file source; every TF2 service reads through it. */
export function tf2JsonSource(): Tf2JsonSource {
	source ??= publishedFirst(
		publishedTf2Data(),
		createTf2JsonSource({
			baseUrl: ENV.TF2_CATALOG_URL ?? defaultBaseUrl(),
			dir: ENV.TF2_CATALOG_DIR || undefined,
		})
	);
	return source;
}
