// "Interested" (#1922) and the list of who wants to play what (#2202).
// `target` is an `interestedKey`: a server, playlist, map, mission, contract
// or record.
//   GET  /api/servers/interested?target=       how many and who (public)
//   GET  /api/servers/interested/list          everything players want (public)
//   POST /api/servers/interested               { target } I am interested
//   POST /api/servers/interested/leave         { target } not any more
//   GET  /api/servers/interested/join?target=  where the Join button goes
//   GET  /api/servers/interested/targets       everything there is to pick
//                                              (public; ?for=tiles: a few)
import {
	type InterestedTarget,
	interestedInputSchema,
	interestedJoinSchema,
	interestedListSchema,
	interestedStateSchema,
	parseInterested,
	pickTargetsQuerySchema,
	pickTargetsSchema,
} from "@hype/contracts/interested";
import { mongoose } from "@hype/db";
import { Hono } from "hono";

import {
	type AppContext,
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { readJoin } from "../../services/servers/interested/join";
import {
	addInterest,
	dropInterest,
	type InterestedPlayer,
	listInterest,
	readInterest,
	type Viewer,
} from "../../services/servers/interested/service";
import {
	pickTargets,
	tilesOf,
} from "../../services/servers/interested/targets";
import { assertNotBanned } from "../chat/context";

const playerOf = (c: AppContext): InterestedPlayer => ({
	steamId: currentProfile(c).steamId,
	userId: new mongoose.Types.ObjectId(currentUser(c).id),
});

/** Who looks at it, signed in or not. */
function viewerOf(c: AppContext): Viewer {
	const user = c.get("user");
	const steamId = c.get("profile")?.steamId;
	return user && steamId ? { steamId, userId: user.id } : null;
}

/** The schema let it through, so it reads back. */
function targetOf({ target }: { target: string }): InterestedTarget {
	const parsed = parseInterested(target);
	if (!parsed) {
		throw new HttpError(400, "BAD_TARGET", "Unknown target.");
	}
	return parsed;
}

export const interestedRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: interestedStateSchema,
			summary: "Who wants to play one thing",
		}),
		validate("query", interestedInputSchema),
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json(
				await readInterest(targetOf(c.req.valid("query")), viewerOf(c))
			);
		}
	)
	.get(
		"/list",
		describe({
			response: interestedListSchema,
			summary: "Who wants to play what now",
		}),
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json(await listInterest(viewerOf(c)));
		}
	)
	.post(
		"/",
		describe({
			response: interestedStateSchema,
			summary: "I want to play this",
		}),
		requireUser,
		rateLimit({ key: "servers.interested", max: 60, windowMs: 60 * 60_000 }),
		validate("json", interestedInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await addInterest(targetOf(c.req.valid("json")), playerOf(c))
			);
		}
	)
	.post(
		"/leave",
		describe({
			response: interestedStateSchema,
			summary: "I do not want to play this any more",
		}),
		requireUser,
		rateLimit({
			key: "servers.interestedLeave",
			max: 120,
			windowMs: 60 * 60_000,
		}),
		validate("json", interestedInputSchema),
		async (c) =>
			c.json(await dropInterest(targetOf(c.req.valid("json")), playerOf(c)))
	)
	.get(
		"/join",
		describe({
			response: interestedJoinSchema,
			summary: "Where players who want the same meet now",
		}),
		requireUser,
		rateLimit({ key: "servers.interestedJoin", max: 120, windowMs: 60_000 }),
		validate("query", interestedInputSchema),
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json(
				await readJoin(
					targetOf(c.req.valid("query")),
					currentProfile(c).steamId
				)
			);
		}
	)
	.get(
		"/targets",
		describe({
			response: pickTargetsSchema,
			summary: "Everything a player or a party can pick to play",
		}),
		validate("query", pickTargetsQuerySchema),
		async (c) => {
			const all = await pickTargets();
			// The same for everybody. The pages keep it a minute themselves.
			cacheFor(c, 30, { staleWhileRevalidate: 60 });
			return c.json(c.req.valid("query").for === "tiles" ? tilesOf(all) : all);
		}
	);
