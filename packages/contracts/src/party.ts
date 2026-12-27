// Parties (titantf/titan#2202): members, a leader, what they play, ready.
// Every answer to a change is the whole `PartyState`, so a page shows it at
// once and the same on every device.
//
// GET  /api/servers/party               -> PartyState (read only)
// POST /api/servers/party               { joinMode?, target? } -> start one
// POST /api/servers/party/check         -> PartyState (I am still here)
// POST /api/servers/party/settings      { joinMode?, target? } (leader)
// POST /api/servers/party/ready         { ready }
// POST /api/servers/party/join          { code | id, leave? }
// POST /api/servers/party/leave
// POST /api/servers/party/invites       { steamId } (any member)
// POST /api/servers/party/invites/decline  { id }
// POST /api/servers/party/requests      { accept, steamId } (leader)
// POST /api/servers/party/requests/cancel  { id } I do not want to join any more
// POST /api/servers/party/remove        { steamId } (leader)
// POST /api/servers/party/lead          { steamId } (leader)
// POST /api/servers/party/code          a new invite link (leader)
// GET  /api/servers/party/chat          the party's chat, see ./party-chat.ts
// GET  /api/servers/party/open          -> OpenParties (public)
// GET  /api/servers/party/link/:code    -> PartyPreview (public)
import { z } from "zod";

import { challengeTargetSchema } from "./challenge-now";
import { flairLoadoutSchema } from "./flair";
import { INTERESTED_TARGET_MAX, parseInterested } from "./interested-limits";
import {
	PARTY_JOIN_MODES,
	PARTY_MAX,
	PARTY_WAITING_MAX,
	readPartyCode,
} from "./party-limits";

export * from "./party-limits";

const partyId = z.string().regex(/^[0-9a-f]{24}$/);
const steamId = z.string().regex(/^\d{17}$/);
const joinMode = z.enum(PARTY_JOIN_MODES);
const target = z
	.string()
	.max(INTERESTED_TARGET_MAX)
	.refine((key) => parseInterested(key) !== null, "Unknown target");
const code = z
	.string()
	.max(200)
	.refine((text) => readPartyCode(text) !== null, "Unknown code");

export const partySettingsInputSchema = z.object({
	joinMode: joinMode.optional(),
	/** An `interestedKey`; null: nothing picked. */
	target: target.nullable().optional(),
});
export type PartySettingsInput = z.infer<typeof partySettingsInputSchema>;

export const partyReadyInputSchema = z.object({ ready: z.boolean() });

export const partyJoinInputSchema = z
	.object({
		/** The invite link or its code: opens a party in every join mode. */
		code: code.optional(),
		/** A party of the public list, or one the player was invited to. */
		id: partyId.optional(),
		/** Leave the party I am in for this one. */
		leave: z.boolean().optional(),
	})
	.refine((input) => Boolean(input.code) !== Boolean(input.id), {
		message: "Send a code or an id",
	});
export type PartyJoinInput = z.infer<typeof partyJoinInputSchema>;

export const partyPlayerInputSchema = z.object({ steamId });
/** One party: an invite the player turns down, a question they take back. */
export const partyIdInputSchema = z.object({ id: partyId });
export const partyAnswerInputSchema = z.object({
	accept: z.boolean(),
	steamId,
});
export const partyCodeParamSchema = z.object({ code });

export const partyPersonSchema = z.object({
	avatar: z.string(),
	flair: flairLoadoutSchema.nullable(),
	name: z.string(),
	steamId: z.string(),
});
export type PartyPerson = z.infer<typeof partyPersonSchema>;

export const partyMemberSchema = partyPersonSchema.extend({
	/** ISO time of their last sign while away: no open page and on no server of ours. */
	awaySince: z.string().nullable(),
	leader: z.boolean(),
	/** The server they are on now, else null. */
	playingOn: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** The leader always is. */
	ready: z.boolean(),
});
export type PartyMember = z.infer<typeof partyMemberSchema>;

export const partySchema = z.object({
	/** What "Challenge now" gets the party a server with; null: queue instead. */
	challenge: challengeTargetSchema.nullable(),
	/** Its chat (./party-chat.ts): the newest line and what is new to them. */
	chat: z.object({
		last: z.string().nullable(),
		unread: z.number().int().nonnegative(),
	}),
	/** The invite link's code. Members alone see it. */
	code: z.string(),
	id: z.string(),
	/** Players who are invited and have not answered. */
	invited: z.array(partyPersonSchema).max(PARTY_WAITING_MAX),
	joinMode,
	/** Whether the player asking leads it. */
	leading: z.boolean(),
	/** The map whose picture stands for `target`; "" without one. */
	map: z.string(),
	/** Who came first first. */
	members: z.array(partyMemberSchema).max(PARTY_MAX),
	/** What the party does right now; null: nothing. */
	play: z
		.object({ kind: z.enum(["queue", "challenge"]), title: z.string() })
		.nullable(),
	/** Who asked to join. The leader alone sees them. */
	requests: z.array(partyPersonSchema).max(PARTY_WAITING_MAX),
	/** The most players it can have. */
	size: z.number().int().positive(),
	/** What they play, an `interestedKey`; null: nothing picked. */
	target: z.string().nullable(),
	/** The name of `target`, else "". */
	title: z.string(),
});
export type Party = z.infer<typeof partySchema>;

/** A party as everybody may see it: private profiles are counted, not named. */
export const openPartySchema = z.object({
	/** The player asking is on its list of questions. */
	asked: z.boolean(),
	count: z.number().int().positive(),
	/** How many of `count` have a private profile. */
	hidden: z.number().int().nonnegative(),
	id: z.string(),
	joinMode,
	/** The leader when their profile is public. */
	leader: partyPersonSchema.nullable(),
	/** The map whose picture stands for `target`; "" without one. */
	map: z.string(),
	people: z.array(partyPersonSchema).max(PARTY_MAX),
	size: z.number().int().positive(),
	target: z.string().nullable(),
	title: z.string(),
});
export type OpenParty = z.infer<typeof openPartySchema>;

export const openPartiesSchema = z.object({ items: z.array(openPartySchema) });
export type OpenParties = z.infer<typeof openPartiesSchema>;

export const partyInviteSchema = openPartySchema.extend({
	/** Who invited them. */
	from: z.string(),
	/** ISO time the invite ends. */
	until: z.string(),
});
export type PartyInvite = z.infer<typeof partyInviteSchema>;

export const partyStateSchema = z.object({
	/** Invites that wait for the player's answer, the newest first. */
	invites: z.array(partyInviteSchema),
	/** The player's party; null when in none. */
	party: partySchema.nullable(),
});
export type PartyState = z.infer<typeof partyStateSchema>;

export const partyPreviewSchema = z.object({
	/** Null: the link is old or the party is over. */
	party: openPartySchema.nullable(),
});
export type PartyPreview = z.infer<typeof partyPreviewSchema>;
