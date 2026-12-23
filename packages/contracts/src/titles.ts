/**
 * Titles: response and request schemas of `/api/titles`. The catalogue, the
 * wording and the rules are zod free in ./titles-catalog (client bundles
 * import them from there).
 */
import { z } from "zod";

import { flairLoadoutSchema } from "./flair";
import { TITLE_ICONS, TITLE_TONES } from "./titles-catalog";
import { unusualEffectSchema } from "./unusual-schemas";

export {
	ALL_TITLES,
	DAILY_TITLE_IDS,
	DAILY_TITLES,
	type DailyTitleId,
	formatPlayed,
	REGION_OWNER_MIN_SECONDS,
	REGION_OWNER_XP_BOOST_PCT,
	REGION_TITLES,
	regionOfTitle,
	regionOwnerId,
	TITLE_ICONS,
	TITLE_TONE_HEX,
	TITLE_TONES,
	type TitleDef,
	type TitleIcon,
	type TitlePeriod,
	type TitleRef,
	type TitleTone,
	titleAmountText,
	titleDef,
	titlePriority,
	titleTooltip,
	titleValueText,
	titleXpBoostPct,
} from "./titles-catalog";

/** The title beside a name on every player reference (`TitleRef`). */
export const titleRefSchema = z.object({
	color: z.string().optional(),
	id: z.string(),
	key: z.string().optional(),
	name: z.string().optional(),
	others: z.array(z.string()).optional(),
	unusual: unusualEffectSchema.optional(),
});

/** A coloured run of a name tag (`NameTagRun`, ./name-tags). */
const nameTagRunSchema = z.object({ color: z.string(), text: z.string() });

/** One worn name tag (`NameTag`, ./name-tags). */
const nameTagSchema = z.object({
	color: z.string(),
	runs: z.array(nameTagRunSchema).optional(),
	text: z.string(),
});

/** A player on the titles page: what a face and a linked name need. */
export const titlePlayerSchema = z.object({
	avatar: z.string(),
	flair: flairLoadoutSchema.nullable(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
	/** Name tags of their active loadout preset, absent when none is worn. */
	tags: z
		.object({
			back: nameTagSchema.nullable().optional(),
			front: nameTagSchema.nullable().optional(),
		})
		.nullable()
		.optional(),
});
export type TitlePlayer = z.infer<typeof titlePlayerSchema>;

/** Who holds a title now. A private profile holds it without being named. */
export const titleHolderSchema = z.object({
	awardedAt: z.string(),
	/** Null for a private profile ("a private player"). */
	player: titlePlayerSchema.nullable(),
	/** Id of the stored row: what a staff member revokes. */
	rowId: z.string(),
	/** The winning number in words: "gifted 14 players". */
	text: z.string(),
	value: z.number(),
});
export type TitleHolder = z.infer<typeof titleHolderSchema>;

/** Who has held a title the most often, over all its periods. */
export const titleMostHeldSchema = z.object({
	/** Null for a private profile ("a private player"). */
	player: titlePlayerSchema.nullable(),
	times: z.number().int().min(1),
});
export type TitleMostHeld = z.infer<typeof titleMostHeldSchema>;

/** One of the leaders of the running race. */
export const titleRaceRowSchema = z.object({
	place: z.number().int(),
	/** Null for a private profile ("a private player"). */
	player: titlePlayerSchema.nullable(),
	/** False while below the minimum: leading, but could not win yet. */
	qualified: z.boolean(),
	/** The number so far, with its unit: "9 players". */
	text: z.string(),
	value: z.number(),
});
export type TitleRaceRow = z.infer<typeof titleRaceRowSchema>;

/** The signed-in player's own number in a race. */
export const titleStandingSchema = z.object({
	/** False when they cannot win it (banned, or no country for a region). */
	eligible: z.boolean(),
	/** Their place among eligible players, null with nothing counted yet. */
	place: z.number().int().nullable(),
	/** False while below the minimum. */
	qualified: z.boolean(),
	text: z.string(),
	value: z.number(),
});
export type TitleStanding = z.infer<typeof titleStandingSchema>;

export const titleCardSchema = z.object({
	/** XP boost in percent while holding it (0 = no benefit). */
	boostPct: z.number().int(),
	holder: titleHolderSchema.nullable(),
	how: z.string(),
	icon: z.enum(TITLE_ICONS),
	id: z.string(),
	label: z.string(),
	/** The signed-in player's standing in the running race, null when signed out. */
	me: titleStandingSchema.nullable(),
	minimumText: z.string(),
	/** The player who has held it the most, null while nobody has. */
	mostHeld: titleMostHeldSchema.nullable(),
	name: z.string(),
	/** The top 3 of the running period: who would hold it next. */
	race: z.array(titleRaceRowSchema),
	/** Region id of a region owner title, null for daily titles. */
	region: z.string().nullable(),
	/** What puts a player with nothing counted yet on the board. */
	start: z.string(),
	/**
	 * `held`; `resting` (nobody reached the minimum); `revoked` (staff took it
	 * away, it rests until it moves); `pending` (the period just started and
	 * the award job has not run yet).
	 */
	state: z.enum(["held", "resting", "revoked", "pending"]),
	tone: z.enum(TITLE_TONES),
});
export type TitleCard = z.infer<typeof titleCardSchema>;

export const titlesPageSchema = z.object({
	daily: z.array(titleCardSchema),
	/** The UTC day whose holders are shown ("YYYY-MM-DD"). */
	day: z.string(),
	/** When the daily titles move next: the coming 00:00 UTC. */
	movesAt: z.string(),
	regions: z.array(titleCardSchema),
	viewer: z
		.object({
			/** Themselves, for their own row; also with a private profile. */
			player: titlePlayerSchema.nullable(),
			/** Their region (from the country on their profile), null without one. */
			region: z.string().nullable(),
			/** True for admins and up: they may take a title away. */
			staff: z.boolean(),
		})
		.nullable(),
	/** The Monday (UTC) that started the week whose region owners are shown. */
	week: z.string(),
	/** When the region titles move next: the coming Monday 00:00 UTC. */
	weekMovesAt: z.string(),
});
export type TitlesPage = z.infer<typeof titlesPageSchema>;

/** A title on a profile: held now. */
export const heldTitleSchema = z.object({
	boostPct: z.number().int(),
	icon: z.enum(TITLE_ICONS),
	id: z.string(),
	label: z.string(),
	name: z.string(),
	text: z.string(),
	tone: z.enum(TITLE_TONES),
	/** When it moves on (ISO). */
	until: z.string(),
});
export type HeldTitle = z.infer<typeof heldTitleSchema>;

export const titleHistoryRowSchema = z.object({
	id: z.string(),
	/** First day of the last period it was held ("YYYY-MM-DD", UTC). */
	lastDay: z.string(),
	name: z.string(),
	times: z.number().int(),
});

export const playerTitlesSchema = z.object({
	current: z.array(heldTitleSchema),
	history: z.array(titleHistoryRowSchema),
});
export type PlayerTitles = z.infer<typeof playerTitlesSchema>;

export const titleRevokeResultSchema = z.object({
	id: z.string(),
	revoked: z.literal(true),
	titleId: z.string(),
});
export type TitleRevokeResult = z.infer<typeof titleRevokeResultSchema>;

/** A holder on the home page band (public profiles only). */
export interface HomeTitleHolder {
	id: string;
	player: TitlePlayer;
	/** "gifted 14 players". */
	text: string;
}
