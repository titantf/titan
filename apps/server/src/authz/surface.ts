// The whole route surface for the authorization suites (authz/*.test.ts).
// A route behind an admin flag that is off by default 404s for everyone and
// is left out of /api/openapi.json, which would hide its real gates. So the
// suites switch every flag on and read the spec with those routes in.
// Test-only; import it after DATABASE_URL is set, like ./personas.
import { FEATURE_FLAG_KEYS } from "@hype/contracts/flag-registry";
import { FeatureFlagModel } from "@hype/db";

import { API_INFO, generateOpenApi } from "../lib/openapi";
import { clearFlagsCache } from "../services/core/flags";

/** The part of the OpenAPI spec the suites read. */
export interface SurfaceSpec {
	paths: Record<
		string,
		Record<string, { "x-required-role"?: string; security?: object[] }>
	>;
}

/** Every admin flag on, in the suite's database and the flags cache. */
export async function enableAllFlags(): Promise<void> {
	await FeatureFlagModel.insertMany(
		FEATURE_FLAG_KEYS.map((key) => ({ enabled: true, key }))
	);
	clearFlagsCache();
}

/** The app's OpenAPI spec, routes behind a flag that is off by default included. */
export const fullSpec = (app: Parameters<typeof generateOpenApi>[0]) =>
	generateOpenApi(app, API_INFO, {
		includeUnlisted: true,
	}) as unknown as SurfaceSpec;
