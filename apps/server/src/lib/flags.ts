// `requireFlag(key)`: routes of a feature behind a flag answer like a route
// that does not exist (`404 NOT_FOUND`) while the flag is off. A flag that is
// off by default also keeps its routes out of /api/openapi.json, so a hidden
// feature is not listed in the API reference before it ships.
import type { FeatureFlagKey } from "@hype/contracts/flag-registry";
import { FEATURE_FLAGS } from "@hype/contracts/flag-registry";
import type { MiddlewareHandler } from "hono";

import { isFlagEnabled } from "../services/core/flags";
import { notFound } from "./errors";
import type { AppEnv } from "./http";
import { tagRoute } from "./route-meta";

export const requireFlag = (key: FeatureFlagKey): MiddlewareHandler<AppEnv> =>
	tagRoute<MiddlewareHandler<AppEnv>>(
		async (_c, next) => {
			if (!(await isFlagEnabled(key))) {
				throw notFound();
			}
			await next();
		},
		{ kind: "flag", listed: FEATURE_FLAGS[key].default }
	);
