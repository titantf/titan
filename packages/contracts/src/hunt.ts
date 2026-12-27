// The Hunt (#387): nine cards, one for each class, are hidden one after the
// other on Titan's game servers. There is one copy of each. The first player
// who holds all nine wins an Iconic item, gems and a title. A card can be
// traded, sold or given away, and still counts for whoever holds it then.
// Hunts can start and end by themselves, and a card whose holder stopped
// playing can go back into play (#2027, ./hunt-run.ts).
//
//   GET   /api/hunt                         public  the hunt that runs, else the last one won
//   GET   /api/hunt/mine                    user    which of its cards I hold
//   POST  /api/hunt/claim                   user    "I have all nine": take the win
//   GET   /api/admin/hunts                  admin   every hunt, and the prizes to choose from
//   POST  /api/admin/hunts                  admin   write a hunt (nobody sees it yet)
//   PATCH /api/admin/hunts/:number          admin   change it before it starts
//   POST  /api/admin/hunts/:number/start    admin   start it (needs an Iconic prize)
//   POST  /api/admin/hunts/:number/cancel   admin   end it without a winner
//   GET   /api/admin/hunts/cards            admin   found cards, and when each goes back
//   PUT   /api/admin/hunts/settings         admin   what runs by itself, and the queue of prizes
//
// The game servers read `GET /api/game/v1/hunt` and send `hunt.card.placed`
// and `hunt.card.claim` (@hype/game-contract).
import { z } from "zod";

import { huntSettingsSchema, objectIdText } from "./hunt-run";
import { playerRefSchema } from "./player-ref";

/** The page of the hunt. */
export const HUNT_PATH = "/hunt";

/** How the cards look. A theme is only listed once it has its own pictures. */
export const HUNT_THEMES = ["cards"] as const;
export type HuntTheme = (typeof HUNT_THEMES)[number];

/** Store item type of the cards. */
export const HUNT_CARD_TYPE = "Hunt Card";

/** The cards in the order they are hidden; card 1 is the first. */
const CARD_CLASSES = [
	["scout", "Scout"],
	["soldier", "Soldier"],
	["pyro", "Pyro"],
	["demoman", "Demoman"],
	["heavy", "Heavy"],
	["engineer", "Engineer"],
	["medic", "Medic"],
	["sniper", "Sniper"],
	["spy", "Spy"],
] as const;

export interface HuntCard {
	/** 1 to 9. */
	card: number;
	/** A picture in apps/web/public (credits: art/classes/CREDITS.md). */
	image: string;
	name: string;
}

export const HUNT_CARDS: readonly HuntCard[] = CARD_CLASSES.map(
	([key, label], index) => ({
		card: index + 1,
		image: `art/classes/${key}-red.webp`,
		name: `${label} Card`,
	})
);
export const HUNT_CARD_COUNT = HUNT_CARDS.length;

/** "Scout Card" of card 1. */
export const huntCardName = (card: number): string =>
	HUNT_CARDS[card - 1]?.name ?? "Card";

/** What the winner gets with the prize. */
export const HUNT_GEMS = 2000;
export const HUNT_TITLE_KEY = "event.hunt";
export const HUNT_TITLE_TEXT = "Hunt Winner";
export const HUNT_TITLE_COLOR = "FFB000";

/** Every card of every hunt is its own store item: 6300 + hunt x 10 + card. */
const CARD_ITEM_BASE = 6300;
/** The last hunt whose items stay clear of the next known ids. */
export const HUNT_NUMBER_MAX = 300;

export const huntCardLegacyId = (hunt: number, card: number): number =>
	CARD_ITEM_BASE + hunt * 10 + card;

export const HUNT_LIMITS = {
	/** Minutes between a find and the next card. */
	gapMinutes: { max: 7 * 24 * 60, min: 5 },
	name: { max: 60, min: 3 },
} as const;
export const HUNT_GAP_DEFAULT = 120;

/** Minutes after a card is out until the site tells more about where it is. */
export const HUNT_CLUE_MINUTES = { area: 12, map: 6, mode: 0 } as const;
export const HUNT_CLUE_KINDS = ["mode", "map", "area"] as const;
export type HuntClueKind = (typeof HUNT_CLUE_KINDS)[number];

/** `over`: its time was up and nobody held a card, so nobody won (#2027). */
export const HUNT_STATES = [
	"draft",
	"running",
	"won",
	"over",
	"cancelled",
] as const;
export type HuntState = (typeof HUNT_STATES)[number];

/** Error codes of a claim, next to the usual ones. */
export const HUNT_OVER = "HUNT_OVER";
export const HUNT_CARDS_MISSING = "HUNT_CARDS_MISSING";

const huntNumber = z.number().int().min(1).max(HUNT_NUMBER_MAX);
const cardNumber = z.number().int().min(1).max(HUNT_CARD_COUNT);

export const huntItemSchema = z.object({
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
});
export type HuntItem = z.infer<typeof huntItemSchema>;

const huntPlayerSchema = z.object({ name: z.string(), steamId: z.string() });
export type HuntPlayer = z.infer<typeof huntPlayerSchema>;

/** Where the copy of a card is now. */
export const HUNT_CARD_PLACES = [
	"inventory",
	"wrapped",
	"listing",
	"auction",
	"bundle",
	"collection",
	"elsewhere",
] as const;
export type HuntCardPlace = (typeof HUNT_CARD_PLACES)[number];

/** Who has a found card now. Only a card in an `inventory` counts for the win. */
export const huntHolderSchema = z.object({
	/** The auction it is in, for its page. */
	auctionId: z.string().nullable(),
	place: z.enum(HUNT_CARD_PLACES),
	player: playerRefSchema,
});
export type HuntHolder = z.infer<typeof huntHolderSchema>;

export const huntCardViewSchema = z.object({
	card: cardNumber,
	/** ISO time it was found; null while it is still to find. */
	foundAt: z.string().nullable(),
	/** Who found it, not who holds it now. */
	foundBy: playerRefSchema.nullable(),
	/** The map it was found on. */
	foundMap: z.string().nullable(),
	/** Who holds it now; null while nobody has it. */
	holder: huntHolderSchema.nullable(),
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
});
export type HuntCardView = z.infer<typeof huntCardViewSchema>;

export const huntClueSchema = z.object({
	kind: z.enum(HUNT_CLUE_KINDS),
	text: z.string(),
});
export type HuntClue = z.infer<typeof huntClueSchema>;

/**
 * What goes on now.
 * - `waiting`: the next card comes at `nextAt` (soon, when that is in the past)
 * - `hidden`: `card` is on a server; `clues` say where, more at `nextClueAt`
 * - `race`: all nine are found, nobody has won yet
 * - `over`: it has ended
 */
export const huntNowSchema = z.object({
	card: cardNumber.nullable(),
	clues: z.array(huntClueSchema),
	nextAt: z.string().nullable(),
	nextClueAt: z.string().nullable(),
	phase: z.enum(["waiting", "hidden", "race", "over"]),
});
export type HuntNow = z.infer<typeof huntNowSchema>;

/** A player and the cards that count for them now. */
export const huntStandingSchema = z.object({
	cards: z.array(cardNumber),
	player: playerRefSchema,
});
export type HuntStanding = z.infer<typeof huntStandingSchema>;

export const huntViewSchema = z.object({
	cards: z.array(huntCardViewSchema),
	endedAt: z.string().nullable(),
	/** When it ends at the latest; null for a hunt from before #2027. */
	endsAt: z.string().nullable(),
	found: z.number().int(),
	gems: z.number().int(),
	name: z.string(),
	now: huntNowSchema,
	number: huntNumber,
	prize: huntItemSchema.nullable(),
	/** Who would win if the time was up now, the best first; empty after the end. */
	standings: z.array(huntStandingSchema),
	startedAt: z.string().nullable(),
	state: z.enum(["running", "won", "over"]),
	theme: z.enum(HUNT_THEMES),
	/** The title the winner gets. */
	title: z.string(),
	winner: playerRefSchema.nullable(),
	/** How many cards the winner held; fewer than nine when the time was up. */
	winnerCards: z.number().int().nullable(),
});
export type HuntView = z.infer<typeof huntViewSchema>;

export const huntAnswerSchema = z.object({
	hunt: huntViewSchema.nullable(),
	/** The hunt after this one; null while one runs or staff start them by hand. */
	next: z
		.object({ at: z.string(), prize: huntItemSchema.nullable() })
		.nullable(),
	/** Days without play until a card goes back into play; null when none does. */
	returnDays: z.number().int().nullable(),
});
export type HuntAnswer = z.infer<typeof huntAnswerSchema>;

export const huntMineSchema = z.object({
	/** The cards I hold now, unwrapped, as numbers 1 to 9. */
	held: z.array(cardNumber),
	/** The hunt that runs; null when there is none. */
	hunt: huntNumber.nullable(),
	/** When each card of mine goes back into play if I don't play until then. */
	leaves: z.array(z.object({ at: z.string(), card: cardNumber })),
});
export type HuntMine = z.infer<typeof huntMineSchema>;

export const huntClaimInputSchema = z.object({ hunt: huntNumber });
export type HuntClaimInput = z.infer<typeof huntClaimInputSchema>;

export const huntClaimResultSchema = z.object({
	gems: z.number().int(),
	hunt: huntNumber,
	prize: huntItemSchema.nullable(),
	/** True when this player had already won it: nothing was paid again. */
	repeated: z.boolean(),
	title: z.string(),
});
export type HuntClaimResult = z.infer<typeof huntClaimResultSchema>;

/* ---------------------------------- staff --------------------------------- */

/** What the hunts do by themselves, as staff see it. */
export const huntRunViewSchema = huntSettingsSchema
	.omit({ queue: true })
	.extend({
		/** When the next one starts; null while one runs or `auto` is off. */
		nextAt: z.string().nullable(),
		/** The prizes of the hunts to come, the next one first. */
		queue: z.array(huntItemSchema),
	});
export type HuntRunView = z.infer<typeof huntRunViewSchema>;

/**
 * The found cards of the running hunt and when each goes back. Reading it
 * changes nothing: staff look here before they turn that on.
 */
export const staffHuntCardsSchema = z.object({
	cards: z.array(
		z.object({
			card: cardNumber,
			/** It would go back in the next minute. */
			due: z.boolean(),
			holder: huntPlayerSchema.nullable(),
			/** ISO time from which the days without play count. */
			idleSince: z.string().nullable(),
			leavesAt: z.string().nullable(),
			place: z.enum(HUNT_CARD_PLACES).nullable(),
			warnedAt: z.string().nullable(),
			/** Why it stays or goes, in one line. */
			why: z.string(),
		})
	),
});
export type StaffHuntCards = z.infer<typeof staffHuntCardsSchema>;

export const staffHuntSchema = z.object({
	/** Where a card is out now; staff only. */
	hidden: z
		.object({
			card: cardNumber,
			/** ISO time the game server said the card is there; null until then. */
			confirmedAt: z.string().nullable(),
			map: z.string(),
			serverId: z.string(),
		})
		.nullable(),
	endedAt: z.string().nullable(),
	endsAt: z.string().nullable(),
	found: z.number().int(),
	gapMinutes: z.number().int(),
	name: z.string(),
	nextAt: z.string().nullable(),
	number: huntNumber,
	prize: huntItemSchema.nullable(),
	startedAt: z.string().nullable(),
	state: z.enum(HUNT_STATES),
	theme: z.enum(HUNT_THEMES),
	winner: huntPlayerSchema.nullable(),
	winnerCards: z.number().int().nullable(),
});
export type StaffHunt = z.infer<typeof staffHuntSchema>;

export const staffHuntsSchema = z.object({
	/** Newest first. */
	hunts: z.array(staffHuntSchema),
	/** Iconic items nobody has or had, free to be a prize. */
	prizes: z.array(huntItemSchema),
	run: huntRunViewSchema,
});
export type StaffHunts = z.infer<typeof staffHuntsSchema>;

const huntNameInput = z
	.string()
	.trim()
	.min(HUNT_LIMITS.name.min)
	.max(HUNT_LIMITS.name.max);
const gapInput = z
	.number()
	.int()
	.min(HUNT_LIMITS.gapMinutes.min)
	.max(HUNT_LIMITS.gapMinutes.max);

export const huntCreateSchema = z.object({
	gapMinutes: gapInput.default(HUNT_GAP_DEFAULT),
	name: huntNameInput,
	prizeItemId: objectIdText.nullable().default(null),
	theme: z.enum(HUNT_THEMES).default("cards"),
});
export type HuntCreate = z.infer<typeof huntCreateSchema>;

/** Only what is sent changes. */
export const huntEditSchema = z.object({
	gapMinutes: gapInput.optional(),
	name: huntNameInput.optional(),
	prizeItemId: objectIdText.nullable().optional(),
	theme: z.enum(HUNT_THEMES).optional(),
});
export type HuntEdit = z.infer<typeof huntEditSchema>;

export const huntNumberParamSchema = z.object({
	number: z.coerce.number().int().min(1).max(HUNT_NUMBER_MAX),
});
