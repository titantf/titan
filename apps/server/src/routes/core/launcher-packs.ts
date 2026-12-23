// The launcher's report of a player's content packs (/api/core/launcher-packs,
// issue #1442): which Titan packs are turned on and in which version, so a
// game server can tell an outdated player how to update.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	PACK_VERSION_RE,
	packKeySchema,
} from "../../services/content/manifest";
import { saveLauncherPacks } from "../../services/core/launcher-packs";

/** Packs in one report; Titan has a few dozen. */
export const MAX_REPORTED_PACKS = 100;
/** Room for 100 of the longest keys and versions. */
export const MAX_REPORT_BYTES = 16 * 1024;

/** Unknown keys are refused, so a report can't name a player or carry a path. */
const reportInput = z.strictObject({
	packs: z
		.array(
			z.strictObject({
				key: packKeySchema,
				version: z.string().regex(PACK_VERSION_RE, "Not a pack version"),
			})
		)
		.max(MAX_REPORTED_PACKS)
		.refine(
			(packs) => new Set(packs.map((pack) => pack.key)).size === packs.length,
			"A pack is listed twice"
		)
		.describe("Every Titan pack that is turned on; [] when there is none"),
});

const reportResponse = z.object({
	packs: z.array(z.object({ key: z.string(), version: z.string() })),
	reportedAt: z.iso.datetime().describe("When the API got this report"),
});

export const launcherPacksRoutes = new Hono<AppEnv>()
	/** PUT /api/core/launcher-packs { packs } → the report as stored. */
	.put(
		"/",
		describe({
			description:
				"The Titan launcher sends which Titan content packs are turned on in the signed-in player's TF2, and their versions. A report replaces the one before, so sending it again is harmless. It always belongs to the account of the session.",
			response: reportResponse,
			summary: "Report your installed content packs",
		}),
		requireUser,
		rateLimit({ key: "core.launcher-packs", max: 30, windowMs: 10 * 60_000 }),
		bodyLimit({
			maxSize: MAX_REPORT_BYTES,
			onError: () => {
				throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Report is too large");
			},
		}),
		validate("json", reportInput),
		async (c) =>
			c.json(
				await saveLauncherPacks(currentUser(c).id, c.req.valid("json").packs)
			)
	);
