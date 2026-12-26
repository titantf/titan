// Parties (titantf/titan#2202): players who go to a server together. The
// shapes and the list of endpoints are in packages/contracts/src/party.ts.
import {
	openPartiesSchema,
	partyAnswerInputSchema,
	partyCodeParamSchema,
	partyIdInputSchema,
	partyJoinInputSchema,
	partyPlayerInputSchema,
	partyPreviewSchema,
	partyReadyInputSchema,
	partySettingsInputSchema,
	partyStateSchema,
} from "@hype/contracts/party";
import { mongoose } from "@hype/db";
import { Hono } from "hono";

import {
	type AppContext,
	type AppEnv,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	answerRequest,
	cancelRequest,
	declineInvite,
	invitePlayer,
} from "../../services/servers/party/invites";
import { openParties, previewParty } from "../../services/servers/party/open";
import type { PartyPlayer } from "../../services/servers/party/rules";
import {
	changeSettings,
	checkParty,
	handOverLead,
	joinParty,
	leaveParty,
	removeMember,
	renewCode,
	setReady,
	startParty,
} from "../../services/servers/party/service";
import { readPartyState } from "../../services/servers/party/view";
import { assertNotBanned } from "../chat/context";

const MINUTE_MS = 60_000;

const playerOf = (c: AppContext): PartyPlayer => ({
	steamId: currentProfile(c).steamId,
	userId: new mongoose.Types.ObjectId(currentUser(c).id),
});

const state = (summary: string) =>
	describe({ response: partyStateSchema, summary });

/** What a leader or a member presses now and then. */
const presses = rateLimit({
	key: "servers.party",
	max: 60,
	windowMs: MINUTE_MS,
});

export const partyRoutes = new Hono<AppEnv>()
	.get("/", state("My party and my invites"), requireUser, async (c) => {
		c.header("Cache-Control", "no-store");
		return c.json(await readPartyState(playerOf(c).userId));
	})
	.post(
		"/",
		state("Start a party"),
		requireUser,
		presses,
		validate("json", partySettingsInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(await startParty(playerOf(c), c.req.valid("json")));
		}
	)
	.post(
		"/check",
		state("Keep my place in my party"),
		requireUser,
		rateLimit({ key: "servers.partyCheck", max: 60, windowMs: MINUTE_MS }),
		async (c) => c.json(await checkParty(playerOf(c)))
	)
	.post(
		"/settings",
		state("Pick what my party plays and who may join"),
		requireUser,
		presses,
		validate("json", partySettingsInputSchema),
		async (c) => c.json(await changeSettings(playerOf(c), c.req.valid("json")))
	)
	.post(
		"/ready",
		state("Ready, or not ready"),
		requireUser,
		presses,
		validate("json", partyReadyInputSchema),
		async (c) => c.json(await setReady(playerOf(c), c.req.valid("json").ready))
	)
	.post(
		"/join",
		state("Join a party, or ask to"),
		requireUser,
		// Few enough that nobody finds a party by guessing codes.
		rateLimit({ key: "servers.partyJoin", max: 12, windowMs: MINUTE_MS }),
		validate("json", partyJoinInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(await joinParty(playerOf(c), c.req.valid("json")));
		}
	)
	.post("/leave", state("Leave my party"), requireUser, presses, async (c) =>
		c.json(await leaveParty(playerOf(c)))
	)
	.post(
		"/invites",
		state("Invite a player to my party"),
		requireUser,
		rateLimit({
			key: "servers.partyInvite",
			max: 20,
			windowMs: 10 * MINUTE_MS,
		}),
		validate("json", partyPlayerInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await invitePlayer(playerOf(c), c.req.valid("json").steamId)
			);
		}
	)
	.post(
		"/invites/decline",
		state("Turn a party invite down"),
		requireUser,
		presses,
		validate("json", partyIdInputSchema),
		async (c) =>
			c.json(await declineInvite(playerOf(c), c.req.valid("json").id))
	)
	.post(
		"/requests",
		state("Let a player into my party, or not"),
		requireUser,
		presses,
		validate("json", partyAnswerInputSchema),
		async (c) => c.json(await answerRequest(playerOf(c), c.req.valid("json")))
	)
	.post(
		"/requests/cancel",
		state("Take my question to join back"),
		requireUser,
		presses,
		validate("json", partyIdInputSchema),
		async (c) =>
			c.json(await cancelRequest(playerOf(c), c.req.valid("json").id))
	)
	.post(
		"/remove",
		state("Remove a player from my party"),
		requireUser,
		presses,
		validate("json", partyPlayerInputSchema),
		async (c) =>
			c.json(await removeMember(playerOf(c), c.req.valid("json").steamId))
	)
	.post(
		"/lead",
		state("Make a member the leader"),
		requireUser,
		presses,
		validate("json", partyPlayerInputSchema),
		async (c) =>
			c.json(await handOverLead(playerOf(c), c.req.valid("json").steamId))
	)
	.post(
		"/code",
		state("Get a new invite link"),
		requireUser,
		presses,
		async (c) => c.json(await renewCode(playerOf(c)))
	)
	.get(
		"/open",
		describe({
			response: openPartiesSchema,
			summary: "Parties that look for players",
		}),
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json({ items: await openParties(c.get("user")?.id ?? null) });
		}
	)
	.get(
		"/link/:code",
		describe({
			response: partyPreviewSchema,
			summary: "The party behind an invite link",
		}),
		rateLimit({ key: "servers.partyLink", max: 30, windowMs: MINUTE_MS }),
		validate("param", partyCodeParamSchema),
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json(
				await previewParty(c.req.valid("param").code, c.get("user")?.id ?? null)
			);
		}
	);
