// Zod shapes of the tournament routes (#108). Limits, the tie rule and the
// cut-off are in ./tournaments.
import { z } from "zod";

import { contestAuthorSchema } from "./art-contests-schemas";
import { isoDateTimeSchema } from "./dates";
import { playerContractTaskInputSchema } from "./player-contracts";
import {
	TOURNAMENT_LIMITS as L,
	ROUND_STATES,
	rewardPlacesProblem,
	scheduleProblem,
	TOURNAMENT_PLAYER_STATUSES,
	TOURNAMENT_STATUSES,
} from "./tournaments";

const iso = z.string().describe("ISO 8601 time (UTC)");
const OBJECT_ID = /^[a-f0-9]{24}$/;
/** Line breaks and other characters nobody can see. */
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u;

const line = (max: number) =>
	z
		.string()
		.trim()
		.min(1)
		.max(max)
		.refine((v) => !HIDDEN.test(v), "Use one line of plain text");

const place = z.number().int().min(1).max(L.placeMax);

/** One reward item with its picture and words, as RewardView. */
const rewardViewSchema = z.object({
	color: z.string().optional(),
	description: z.string(),
	image: z.string(),
	itemId: z.string(),
	label: z.string(),
	legacyItemId: z.number().nullable(),
	name: z.string(),
	quality: z.string(),
	quantity: z.number(),
	type: z.string(),
});

const rewardTierSchema = z.object({
	fromPlace: z.number(),
	items: z.array(rewardViewSchema),
	toPlace: z.number(),
});
export type TournamentRewardTier = z.infer<typeof rewardTierSchema>;

export const tournamentRoundSchema = z.object({
	/** How many went on. Null until the round is counted. */
	advanced: z.number().nullable(),
	/** How many the round was counted for. Null until then. */
	entered: z.number().nullable(),
	endsAt: iso,
	goal: z.number(),
	/** The most that go on. 0: everyone who finishes. */
	keep: z.number(),
	name: z.string(),
	startsAt: iso,
	state: z.enum(ROUND_STATES),
	/** The task in words. */
	task: z.string(),
});
export type TournamentRound = z.infer<typeof tournamentRoundSchema>;

/** One line of a round in play, or of the final placements. */
const standingSchema = z.object({
	/** When the task was finished, if it was. */
	completedAt: iso.nullable(),
	/** The viewer. */
	mine: z.boolean(),
	place: z.number(),
	player: contestAuthorSchema,
	progress: z.number(),
	/** The last round the player was in, counted from 0. */
	round: z.number(),
});
export type TournamentStanding = z.infer<typeof standingSchema>;

const viewerStateSchema = z.object({
	completedAt: iso.nullable(),
	/** The final place; null while playing and for no place. */
	place: z.number().nullable(),
	/** Progress on the task of `round`. */
	progress: z.number(),
	/** The round the player is in or went out in, counted from 0. */
	round: z.number(),
	status: z.enum(TOURNAMENT_PLAYER_STATUSES),
});
export type TournamentViewer = z.infer<typeof viewerStateSchema>;

export const tournamentSchema = z.object({
	/** The round that is on, counted from 0. Null when none is. */
	currentRound: z.number().nullable(),
	description: z.string(),
	endsAt: iso,
	id: z.string(),
	/** The best of the round that is on, live. */
	leaders: z.array(standingSchema),
	/** The viewer's part; null for a visitor and a player who is not in it. */
	me: viewerStateSchema.nullable(),
	name: z.string(),
	/** Players entered so far. */
	players: z.number(),
	rewards: z.array(rewardTierSchema),
	/** Every reward was given. */
	rewardsPaid: z.boolean(),
	rounds: z.array(tournamentRoundSchema),
	startsAt: iso,
	status: z.enum(TOURNAMENT_STATUSES),
	winner: contestAuthorSchema.nullable(),
});
export type Tournament = z.infer<typeof tournamentSchema>;

export const tournamentSummarySchema = z.object({
	endedAt: iso,
	id: z.string(),
	name: z.string(),
	players: z.number(),
	winner: contestAuthorSchema.nullable(),
});
export type TournamentSummary = z.infer<typeof tournamentSummarySchema>;

/** GET /api/tournaments: what the player page opens with. */
export const tournamentHubSchema = z.object({
	/** The one that runs now. */
	current: tournamentSchema.nullable(),
	/** The newest finished one. */
	last: tournamentSchema.nullable(),
	/** The next one with a date. */
	next: tournamentSchema.nullable(),
	/** Finished ones, newest first. */
	past: z.array(tournamentSummarySchema),
});
export type TournamentHub = z.infer<typeof tournamentHubSchema>;

export const tournamentPlacesSchema = z.object({
	items: z.array(standingSchema),
	page: z.number(),
	pages: z.number(),
	perPage: z.number(),
	total: z.number(),
});
export type TournamentPlaces = z.infer<typeof tournamentPlacesSchema>;

/* ---------------------------------- staff --------------------------------- */

const roundInputSchema = z.strictObject({
	endsAt: isoDateTimeSchema,
	/** The most that go on. 0: everyone who finishes. The final keeps one. */
	keep: z.number().int().min(0).max(L.keepMax),
	name: line(L.roundNameMax),
	startsAt: isoDateTimeSchema,
	task: playerContractTaskInputSchema,
});

const rewardInputSchema = z.strictObject({
	itemId: z.string().regex(OBJECT_ID, "Invalid item id"),
	quantity: z.number().int().min(1).max(1_000_000),
});

const tierInputSchema = z.strictObject({
	fromPlace: place,
	items: z.array(rewardInputSchema).min(1).max(L.rewardItemsMax),
	toPlace: place,
});

export const tournamentInputSchema = z
	.strictObject({
		description: z.string().trim().max(L.descriptionMax).default(""),
		name: line(L.nameMax),
		rewards: z.array(tierInputSchema).max(L.rewardTiersMax),
		rounds: z.array(roundInputSchema).min(L.roundsMin).max(L.roundsMax),
		/**
		 * The `version` the editor was opened with. The change is refused when
		 * somebody changed the tournament since; left out, it goes through.
		 */
		version: z.string().max(64).optional(),
	})
	.superRefine(({ rewards, rounds }, ctx) => {
		const dates = scheduleProblem(rounds);
		if (dates) {
			ctx.addIssue({ code: "custom", message: dates, path: ["rounds"] });
		}
		const places = rewardPlacesProblem(rewards);
		if (places) {
			ctx.addIssue({ code: "custom", message: places, path: ["rewards"] });
		}
	});
export type TournamentInput = z.input<typeof tournamentInputSchema>;
export type TournamentValues = z.output<typeof tournamentInputSchema>;

/** One tournament in the staff list, with all the form needs. */
export const staffTournamentSchema = z.object({
	description: z.string(),
	id: z.string(),
	name: z.string(),
	/** Rewards given so far. */
	paid: z.number(),
	players: z.number(),
	rewards: z.array(rewardTierSchema),
	rewardsPaid: z.boolean(),
	rounds: z.array(
		tournamentRoundSchema.extend({
			/** The task as the form sends it. */
			input: playerContractTaskInputSchema,
		})
	),
	/** Placed players who got no reward: banned, deleted or left out. */
	skipped: z.number(),
	status: z.enum(TOURNAMENT_STATUSES),
	/** Of what staff can change; send it back with a change. */
	version: z.string(),
	winner: contestAuthorSchema.nullable(),
});
export type StaffTournament = z.infer<typeof staffTournamentSchema>;

export const staffTournamentsSchema = z.object({
	items: z.array(staffTournamentSchema),
	page: z.number(),
	pages: z.number(),
	perPage: z.number(),
	total: z.number(),
});
export type StaffTournaments = z.infer<typeof staffTournamentsSchema>;

export const tournamentParamSchema = z.object({
	id: z.string().regex(OBJECT_ID, "Invalid id"),
});

export const tournamentPageQuerySchema = z.strictObject({
	page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const tournamentRemovedSchema = z.object({ removed: z.literal(true) });
