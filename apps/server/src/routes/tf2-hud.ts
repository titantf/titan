// Work package: TF2 HUD builder. Mounted at /api/hud by ./index.ts. Public,
// no sign-in: anyone can build a HUD, as with every HUD editor. Nothing is
// stored; a compile only turns the posted layout into a download. Both routes
// are rate limited per account, per address when signed out.
//
//   GET  /defaults  where TF2 puts every panel of the catalogue by default
//   POST /compile   a layout as JSON, or multipart with a "layout" text field
//                   and one "font:<id>" file per uploaded font; answers the
//                   HUD as a zip for tf/custom
//
// Off (404) while an admin has the `hudBuilder` flag switched off; 503
// HUD_BASE_MISSING while the server has no TF2 HUD files (TF2_HUD_BASE_DIR).
// Limits are in @hype/contracts/tf2-hud (TF2_HUD_LIMITS); the request body's
// limit is set for this one path in app.ts (UPLOAD_BODY_LIMITS).
import type { Tf2HudDefaultsBody } from "@hype/contracts/tf2-hud";
import {
	TF2_HUD_DEFAULTS_CACHE_SECONDS,
	TF2_HUD_ERROR_CODES,
	TF2_HUD_LIMITS,
	TF2_HUD_ZIP_TYPE,
} from "@hype/contracts/tf2-hud";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { HUD_LAYOUT_VERSION, hudLayoutSchema } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";

import { notFound } from "../lib/errors";
import type { AppEnv } from "../lib/http";
import { cacheFor, rateLimit, validate } from "../lib/http";
import type { RateLimitOptions } from "../lib/rate-limit";
import type { RouteError } from "../lib/route-meta";
import { describe } from "../lib/route-meta";
import { isFlagSwitchedOn } from "../services/core/flags";
import type { HudBaseSource } from "../services/tf2/hud/base";
import { serverHudBase } from "../services/tf2/hud/base";
import { buildHudDownload } from "../services/tf2/hud/compile";
import { readCompileRequest } from "../services/tf2/hud/compile-request";
import { hudDefaultsBodySchema } from "../services/tf2/hud/schemas";

const MINUTE_MS = 60_000;

/**
 * Both limits count per account, or per address when signed out. The
 * defaults are a cheap cached read, counted in this process; compiles are
 * counted in MongoDB, shared by every instance. Exported so the route tests
 * read the same buckets.
 */
export const HUD_RATE_LIMITS = {
	compile: {
		key: "tf2.hud.compile",
		max: TF2_HUD_LIMITS.compilesPerMinute,
		windowMs: MINUTE_MS,
	},
	defaults: {
		key: "tf2.hud.defaults",
		max: TF2_HUD_LIMITS.defaultsPerMinute,
		store: "memory",
		windowMs: MINUTE_MS,
	},
} as const satisfies Record<string, RateLimitOptions>;

const defaultsLimit = rateLimit(HUD_RATE_LIMITS.defaults);
const compileLimit = rateLimit(HUD_RATE_LIMITS.compile);

/** 404 while an admin has the HUD builder switched off. */
const switchedOn: MiddlewareHandler<AppEnv> = async (_c, next) => {
	if (!(await isFlagSwitchedOn("hudBuilder"))) {
		throw notFound();
	}
	await next();
};

const BASE_MISSING: RouteError = {
	code: TF2_HUD_ERROR_CODES.baseMissing,
	description: "The server has no TF2 HUD files yet",
	status: 503,
};

const COMPILE_ERRORS: RouteError[] = [
	{ code: "VALIDATION_ERROR", status: 400 },
	{ code: TF2_HUD_ERROR_CODES.requestInvalid, status: 400 },
	{ code: TF2_HUD_ERROR_CODES.layoutInvalid, status: 400 },
	{ code: TF2_HUD_ERROR_CODES.requestTimeout, status: 408 },
	{ code: "PAYLOAD_TOO_LARGE", status: 413 },
	{ code: TF2_HUD_ERROR_CODES.fontInvalid, status: 422 },
	{ code: TF2_HUD_ERROR_CODES.compileFailed, status: 422 },
	{ code: TF2_HUD_ERROR_CODES.outputTooLarge, status: 422 },
	{ code: TF2_HUD_ERROR_CODES.compileTimeout, status: 503 },
	BASE_MISSING,
];

/** The routes over one HUD base; the server mounts them over its own. */
export function createTf2HudRoutes(source: HudBaseSource) {
	return (
		new Hono<AppEnv>()
			.use(switchedOn)
			/** GET /api/hud/defaults → { defaults, patchVersion, schemaVersion }. */
			.get(
				"/defaults",
				describe({
					errors: [{ code: "VALIDATION_ERROR", status: 400 }, BASE_MISSING],
					response: hudDefaultsBodySchema,
					summary: "Where TF2 puts every HUD panel by default",
					tags: ["hud"],
				}),
				defaultsLimit,
				validate("query", noQuerySchema),
				(c) => {
					const body: Tf2HudDefaultsBody<HudDefaults> = {
						defaults: source.defaults(),
						patchVersion: source.base().patchVersion,
						schemaVersion: HUD_LAYOUT_VERSION,
					};
					cacheFor(c, TF2_HUD_DEFAULTS_CACHE_SECONDS);
					return c.json(body);
				}
			)
			/** POST /api/hud/compile → the HUD as a zip (attachment). */
			.post(
				"/compile",
				describe({
					contentType: TF2_HUD_ZIP_TYPE,
					description:
						'Send the layout as JSON, or as multipart/form-data with the layout in a text field named "layout" and one file per uploaded font in a field named "font:<id>".',
					errors: COMPILE_ERRORS,
					request: hudLayoutSchema,
					summary: "Compile a HUD layout into a zip for tf/custom",
					tags: ["hud"],
				}),
				compileLimit,
				validate("query", noQuerySchema),
				async (c) => {
					const base = source.base();
					const posted = await readCompileRequest(c.req.raw);
					const download = buildHudDownload(posted, base);
					c.get("log").set({
						hud: {
							fonts: posted.fonts.size,
							zipBytes: download.zip.byteLength,
						},
					});
					return c.body(download.zip, 200, {
						"Cache-Control": "no-store",
						"Content-Disposition": `attachment; filename="${download.fileName}"`,
						"Content-Type": TF2_HUD_ZIP_TYPE,
					});
				}
			)
	);
}

export const tf2HudRoutes = createTf2HudRoutes(serverHudBase);
