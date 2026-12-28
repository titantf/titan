// The Contracts tab of a profile (#3638). Mounted at /api/social/profiles by
// ../social.ts, next to the profile routes.
//
//   GET /:steamId/contracts   what the player works on and what they finished
//
// Read only: a player takes, claims and drops theirs in the hub
// (/api/progression/hub). The answer depends on the viewer (a private profile,
// the player's own switch), so it is never cached publicly.
import { profileContractsSchema } from "@hype/contracts/profile-contracts";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	forbidden,
	HttpError,
	rateLimit,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	canViewContracts,
	profileContracts,
} from "../../services/social/profile-contracts";
import { canViewProfile, loadProfileDoc } from "../../services/social/profiles";
import { viewerOf } from "./context";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const profileContractRoutes = new Hono<AppEnv>().get(
	"/:steamId/contracts",
	describe({
		errors: [
			{ code: "NOT_FOUND", status: 404 },
			{
				code: "FORBIDDEN",
				description: "The profile is private",
				status: 403,
			},
			{
				code: "PRIVATE_CONTRACTS",
				description: "The player hides their contracts",
				status: 403,
			},
		],
		response: profileContractsSchema,
		summary:
			"A player's contracts, quests, campaigns and team contracts: running, done and lately claimed. Without what is still secret, what only their guild may read, and their own fees, pins and reports.",
		tags: ["social"],
	}),
	rateLimit({ key: "social.profile-contracts", max: 60, windowMs: 60_000 }),
	validate("param", steamIdParam),
	async (c) => {
		const viewer = viewerOf(c);
		const profile = await loadProfileDoc(c.req.valid("param").steamId);
		if (!canViewProfile(profile, viewer)) {
			throw forbidden("This profile is private.");
		}
		if (!canViewContracts(profile, viewer)) {
			throw new HttpError(
				403,
				"PRIVATE_CONTRACTS",
				`${profile.name}'s contracts are set to private.`
			);
		}
		return c.json(await profileContracts(profile));
	}
);
