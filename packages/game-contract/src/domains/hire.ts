// Domain contract: hire (players hire each other as targets on the Idle
// server, `!farmmarket` in titan-hire, titantf/titan#1758).
//
// The plugin shows offers and jobs and relays choices; the website's server
// holds the gems and decides everything with the same rules as `/api/hire`:
// - `GET /hire` lists what concerns the calling server: open offers of its
//   players, questions waiting for a yes, and running jobs;
// - `hire.offer` / `hire.offerClose` put an offer up or take it down;
// - `hire.ask` and `hire.answer` make the deal; the yes holds the gems;
// - `hire.clock` (server scoped) reports the seconds worked in all of one job
//   and why the clock stands still, at every full minute and at every change;
// - `hire.end` ends a job early: worked minutes paid, the rest refunded.
// The seconds are a total, not a step: a report that comes twice or late never
// counts a minute twice. After changing this file run `bun run game:gen-sp`
// and `bun run game:gen-docs`.
import { z } from "zod";

import { cleanString, ObjectIdString } from "../common";
import { defineEvent } from "../registry";

/** Domain key. */
export const hireDomain = "hire" as const;

/**
 * Limits and words of `@hype/contracts/hire-rules` (this package depends on zod
 * only); services/game/hire/contract.test.ts keeps the two the same.
 */
export const HIRE_GAME_LIMITS = {
	maxMinutes: 240,
	maxPrice: 500,
	minMinutes: 5,
	minPrice: 1,
	noteMax: 80,
} as const;
export const HIRE_GAME_KINDS = ["target", "hirer"] as const;
export const HIRE_GAME_STATUSES = [
	"asked",
	"waiting",
	"running",
	"done",
	"declined",
	"expired",
] as const;
export const HIRE_GAME_WAITS = [
	"start",
	"left",
	"team",
	"away",
	"map",
] as const;
export const HIRE_GAME_ENDS = [
	"full",
	"hirer",
	"target",
	"staff",
	"waited",
] as const;

const L = HIRE_GAME_LIMITS;

const minutes = z.number().int().min(L.minMinutes).max(L.maxMinutes);
const price = z.number().int().min(L.minPrice).max(L.maxPrice);
const worked = z
	.number()
	.int()
	.min(0)
	.max(L.maxMinutes * 60);

/** One job as the plugin shows it (flat: ripext reads it by key). */
export const HireGameJob = z.object({
	/** Seconds left to answer (0 when not asked or run out). */
	answerIn: z.number().int(),
	askerSteamId: z.string(),
	/** "" while it is not over. */
	endedWhy: z.enum(["", ...HIRE_GAME_ENDS]),
	feeGems: z.number().int(),
	feePercent: z.number().int(),
	hirerName: z.string(),
	hirerSteamId: z.string(),
	id: z.string(),
	minutes: z.number().int(),
	/** To the target after the fee, so far or in the end. */
	paidGems: z.number().int(),
	pricePerMinute: z.number().int(),
	refundedGems: z.number().int(),
	status: z.enum(HIRE_GAME_STATUSES),
	targetName: z.string(),
	targetSteamId: z.string(),
	totalGems: z.number().int(),
	/** Seconds until a stopped job ends (0 while it runs). */
	waitIn: z.number().int(),
	/** "" while the clock runs. */
	waitWhy: z.enum(["", ...HIRE_GAME_WAITS]),
	workedSeconds: z.number().int(),
});
export type HireGameJob = z.infer<typeof HireGameJob>;

export const HireGameOffer = z.object({
	id: z.string(),
	kind: z.enum(HIRE_GAME_KINDS),
	maxMinutes: z.number().int(),
	minMinutes: z.number().int(),
	name: z.string(),
	note: z.string(),
	pricePerMinute: z.number().int(),
	reputation: z.number(),
	steamId: z.string(),
});
export type HireGameOffer = z.infer<typeof HireGameOffer>;

/** `GET /hire` */
export const HireServerState = z.object({
	feePercent: z.number().int(),
	jobs: z.array(HireGameJob),
	offers: z.array(HireGameOffer),
});
export type HireServerState = z.infer<typeof HireServerState>;

const PLAYER_LIMITS = { perPlayerPerMinute: 20, perServerPerMinute: 300 };

export const HireOfferPayload = z
	.object({
		kind: z.enum(HIRE_GAME_KINDS),
		maxMinutes: minutes,
		minMinutes: minutes,
		/** Left out: the note of the offer stays as it is (#6427). */
		note: cleanString(L.noteMax).optional(),
		pricePerMinute: price,
	})
	.refine((o) => o.minMinutes <= o.maxMinutes, {
		message: "minMinutes must not be more than maxMinutes",
		path: ["minMinutes"],
	});
export const HireOfferResult = z.object({ offerId: z.string() });

export const hireOffer = defineEvent({
	class: "value",
	description:
		"Put up the player's offer (stand as a target, or look for one) or change it; one per player (same rules as POST /api/hire/offer). HIRE_NOT_ALLOWED, HIRE_INVALID.",
	domain: "hire",
	emitters: ["titan-hire"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: HireOfferPayload,
	result: HireOfferResult,
	type: "hire.offer",
});

export const hireOfferClose = defineEvent({
	class: "value",
	description: "Take the player's own offer down. Nothing happens without one.",
	domain: "hire",
	emitters: ["titan-hire"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: z.object({}),
	result: z.object({}),
	type: "hire.offerClose",
});

export const HireJobResult = z.object({ job: HireGameJob });

export const HireAskPayload = z.object({
	/** The fee and price the player saw; HIRE_OFFER_CHANGED when they moved. */
	feePercent: z.number().int().min(0).max(100),
	minutes,
	offerId: ObjectIdString,
	pricePerMinute: price,
	/** Both players are on one internet connection (compared by the plugin). */
	sameAddress: z.boolean().default(false),
});

export const hireAsk = defineEvent({
	class: "value",
	description:
		"Take an offer for a number of minutes; its owner has 2 minutes to answer. No gems move yet. HIRE_OFFER_CHANGED, HIRE_BUSY, HIRE_NOT_ALLOWED, HIRE_NOT_HERE, INSUFFICIENT_FUNDS.",
	domain: "hire",
	emitters: ["titan-hire"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: HireAskPayload,
	result: HireJobResult,
	type: "hire.ask",
});

export const HireAnswerPayload = z.object({
	accept: z.boolean(),
	jobId: ObjectIdString,
	sameAddress: z.boolean().default(false),
});

export const hireAnswer = defineEvent({
	class: "value",
	description:
		"Say yes or no to a question. The yes takes the whole price from the hirer and holds it (ledger reason hire.hold). HIRE_WRONG_STATE when answered or run out, HIRE_BUSY, INSUFFICIENT_FUNDS.",
	domain: "hire",
	emitters: ["titan-hire"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: HireAnswerPayload,
	result: HireJobResult,
	type: "hire.answer",
});

export const HireEndPayload = z.object({
	jobId: ObjectIdString,
	/** Seconds worked in all, as counted on the server. */
	worked,
});

export const hireEnd = defineEvent({
	class: "value",
	description:
		"Take a question back or end the job early: every full minute worked is paid to the target (hire.payout), the rest goes back to the hirer (hire.refund). HIRE_WRONG_STATE when it already ended.",
	domain: "hire",
	emitters: ["titan-hire"],
	immediate: true,
	limits: PLAYER_LIMITS,
	payload: HireEndPayload,
	result: HireJobResult,
	type: "hire.end",
});

/** `run`: the clock runs. The rest: why it stands still. */
export const HIRE_CLOCK_STATES = [
	"run",
	"left",
	"team",
	"away",
	"map",
] as const;

export const HireClockPayload = z.object({
	jobId: ObjectIdString,
	state: z.enum(HIRE_CLOCK_STATES),
	/** Seconds worked in all; the site never takes a smaller number. */
	worked,
});

export const hireClock = defineEvent({
	class: "value",
	description:
		"The clock of one job: seconds worked in all, and whether it runs. Sent at every full minute and whenever it starts or stops. The full time settles the job at once. A job that already ended is answered as it is.",
	domain: "hire",
	emitters: ["titan-hire"],
	limits: { perServerPerMinute: 600 },
	payload: HireClockPayload,
	result: HireJobResult,
	serverScoped: true,
	type: "hire.clock",
});
