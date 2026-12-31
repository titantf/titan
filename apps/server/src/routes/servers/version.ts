// Plugin versioning (legacy `updates` + update_patchnumber.php CI hook). The
// published build is the plugins-stable release (services/servers/stable-build,
// titantf/titan#1044): nothing here sets its numbers.
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import { type AppEnv, safeEqual, unauthorized, validate } from "../../lib/http";
import { describe, documentAuth } from "../../lib/route-meta";
import { getGameVersion } from "../../services/servers/game";
import {
	setPublishedBuildRequired,
	syncPublishedBuild,
} from "../../services/servers/stable-build";

/**
 * POST /api/servers/version/ci — CI hook (Bearer CI_PATCH_SECRET):
 * { patchno: "major.minor.revision.build", name, commit, required: "0"|"1" }.
 * Publishes the plugins-stable build; `patchno` only names the build that
 * `required` is meant for.
 */
const versionCiResponse = z.object({
	build: z.number().int(),
	buildName: z.string(),
	commit: z.string(),
	major: z.number().int(),
	minor: z.number().int(),
	releasedAt: z.string().nullable(),
	required: z.boolean(),
	revision: z.number().int(),
	updatedAt: z.string().nullable(),
});

export const versionRoutes = new Hono<AppEnv>().post(
	"/ci",
	describe({
		description: "CI hook: `Authorization: Bearer $CI_PATCH_SECRET`.",
		errors: [{ code: "UNAUTHORIZED", status: 401 }],
		response: versionCiResponse,
		summary: "Publish a plugin build as the current game version",
	}),
	documentAuth({ role: "ci", schemes: ["bearer"] }),
	(c, next) => {
		const header = c.req.header("authorization") ?? "";
		const token = header.startsWith("Bearer ") ? header.slice(7) : "";
		if (
			!(token && ENV.CI_PATCH_SECRET && safeEqual(token, ENV.CI_PATCH_SECRET))
		) {
			throw unauthorized("Invalid CI token");
		}
		return next();
	},
	validate(
		"json",
		z.object({
			commit: z.string().trim().max(64).default(""),
			name: z.string().trim().max(64).default(""),
			patchno: z
				.string()
				.regex(/^\d+\.\d+\.\d+\.\d+$/, "major.minor.revision.build"),
			required: z.union([z.boolean(), z.enum(["0", "1"])]),
		})
	),
	async (c) => {
		const body = c.req.valid("json");
		// The hook reads plugins-stable now instead of at the next 5-minute
		// run; the body's numbers, name and commit are never stored (#1044).
		// `required` applies only when `patchno` is the build just read.
		await syncPublishedBuild();
		let version = await getGameVersion();
		const required = body.required === true || body.required === "1";
		if (required && !version.required && version.version === body.patchno) {
			version = await setPublishedBuildRequired(true);
		}
		return c.json(version);
	}
);
