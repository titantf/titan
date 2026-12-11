// The TF2 Steam reads at /api/tf2/steam: finding a player from what a person
// types, and what each class of a player has equipped in TF2 itself. The
// server, the web data layer and the tests import these, so each shape is
// written once. Only equipped items leave the server: no asset ids, no trade
// data, never the whole backpack.
//
//   GET /status                        -> SteamStatus
//   GET /players/resolve?q=            -> ResolvedPlayer
//   GET /players/:steamId/equipped     -> PlayerEquipped
//   GET /me/equipped[?refresh=true]    -> PlayerEquipped (the signed-in player)

import { z } from "zod";

import { TF_CLASSES } from "./tf2-creations/common";
import type { LoadoutItem } from "./tf2-creations/loadout-item";
import { loadoutItemSchema } from "./tf2-creations/loadout-item";
import { steamId64Schema } from "./tf2-shared/ids";
import { plainTextSchema } from "./tf2-shared/plain-text";

/** Where the server mounts the routes. */
export const TF2_STEAM_API_PATH = "/api/tf2/steam";

/* ---------------------------------- status --------------------------------- */

/**
 * Whether the player search can be used right now. The routes are behind
 * TF2_STEAM_API_ENABLED: while that is off this read answers 404 FEATURE_OFF
 * like every route of the mount, which a client reads as "off" too.
 */
export const steamStatusSchema = z.object({
	/** True when the server has a Steam Web API key for these reads. */
	profileSearch: z.boolean(),
});
export type SteamStatus = z.infer<typeof steamStatusSchema>;

/* ----------------------------- finding a player ---------------------------- */

/** Longest text read; a profile link with a long path still fits. */
export const PLAYER_QUERY_MAX = 200;
/** Longest titan.tf username or profile key looked up. */
const TITAN_NAME_MAX = 64;
/** What Steam allows in a custom profile URL. */
const VANITY_NAME = /^[\w-]{2,32}$/u;
const PROFILE_LINK =
	/^(?:[Hh][Tt][Tt][Pp][Ss]?:\/\/)?(?:[Ww][Ww][Ww]\.)?[Ss][Tt][Ee][Aa][Mm][Cc][Oo][Mm][Mm][Uu][Nn][Ii][Tt][Yy]\.[Cc][Oo][Mm]\/(?<kind>[Ii][Dd]|[Pp][Rr][Oo][Ff][Ii][Ll][Ee][Ss])\/(?<value>[^/?#]+)(?:[/?#].*)?$/u;

export const resolvePlayerQuerySchema = z.strictObject({
	q: z.string().trim().min(1).max(PLAYER_QUERY_MAX),
});
export type ResolvePlayerQuery = z.infer<typeof resolvePlayerQuerySchema>;

/** What a person typed, read without asking anyone. */
export type PlayerQueryRef =
	/** A SteamID64, bare or in a steamcommunity.com/profiles/ link. */
	| { fromLink: boolean; kind: "steam-id"; steamId: string }
	/** The custom name of a steamcommunity.com/id/ link. */
	| { kind: "vanity"; vanity: string }
	/**
	 * Bare text: a titan.tf username first, then (when Steam could have such a
	 * custom profile name) a Steam profile name.
	 */
	| { kind: "name"; name: string; vanity: string | null };

function steamIdRef(value: string, fromLink: boolean): PlayerQueryRef | null {
	return steamId64Schema.safeParse(value).success
		? { fromLink, kind: "steam-id", steamId: value }
		: null;
}

/**
 * Reads what a person typed into the player search: a SteamID64, a
 * steamcommunity.com profile link (/profiles/<SteamID64> or /id/<name>, with
 * or without https:// and a trailing path), or a name. A link is only read as
 * text, never opened; a link to any other site is null, and so is anything
 * that is none of these.
 */
export function parsePlayerQuery(input: string): PlayerQueryRef | null {
	const text = input.trim();
	if (text.length === 0 || text.length > PLAYER_QUERY_MAX) {
		return null;
	}
	const link = PROFILE_LINK.exec(text);
	if (link) {
		const [, kind = "", value = ""] = link;
		if (kind.toLowerCase() === "profiles") {
			return steamIdRef(value, true);
		}
		return VANITY_NAME.test(value) ? { kind: "vanity", vanity: value } : null;
	}
	if (text.includes("/") || text.length > TITAN_NAME_MAX) {
		return null;
	}
	return (
		steamIdRef(text, false) ?? {
			kind: "name",
			name: text,
			vanity: VANITY_NAME.test(text) ? text : null,
		}
	);
}

/** How the search named the player. */
export const PLAYER_SOURCES = [
	"steam-id",
	"profile-url",
	"vanity",
	"titan",
] as const;
export type PlayerSource = (typeof PLAYER_SOURCES)[number];

export const resolvedPlayerSchema = z.object({
	source: z.enum(PLAYER_SOURCES),
	steamId: steamId64Schema,
	/**
	 * The titan.tf account linked to this Steam account, for the name and
	 * avatar; null when the player has none (then only the Steam id is known).
	 */
	titan: z
		.object({
			/** Avatar as titan.tf stores it; empty when the account has none. */
			avatar: z.string(),
			name: z.string(),
			username: z.string().nullable(),
		})
		.nullable(),
});
export type ResolvedPlayer = z.infer<typeof resolvedPlayerSchema>;

/* ------------------------------ equipped items ----------------------------- */

/** Loadout positions in the order TF2's loadout screen lists them. */
export const EQUIPPED_POSITIONS = [
	"primary",
	"secondary",
	"melee",
	"pda",
	"pda2",
	"building",
	"head",
	"misc",
	"misc2",
] as const;
export type EquippedPosition = (typeof EQUIPPED_POSITIONS)[number];

/** Longest custom name kept, in characters. */
export const EQUIPPED_NAME_MAX = 100;

/**
 * A name tag as answered: one line of plain text. The server leaves out a tag
 * Steam holds that is not (HTML or a control character), never answers it.
 */
export const equippedNameSchema = plainTextSchema(EQUIPPED_NAME_MAX, {
	min: 1,
	singleLine: true,
});

/** Longest item or effect name and icon path the item data may carry. */
const CATALOG_TEXT_MAX = 300;

const colourSchema = z.number().int().min(0).max(0xff_ff_ff);

/**
 * One item a class has equipped: a loadout item (tf2-creations/loadout-item,
 * the shape the builder and saved loadouts take; `paint` is the RED colour)
 * plus what a screen shows beside it. Only items the site's TF2 item data
 * knows for the class are listed, so every one can be drawn and saved.
 */
export const equippedItemSchema = z.object({
	...loadoutItemSchema.shape,
	customName: equippedNameSchema.optional(),
	/** Backpack icon as the item data names it (the stage's iconUrl reads it). */
	icon: z.string().min(1).max(CATALOG_TEXT_MAX).optional(),
	/** 1 Killstreak, 2 Specialized, 3 Professional. */
	killstreak: z.number().int().min(1).max(3).optional(),
	/** The item's name, as TF2 shows it. */
	name: z.string().min(1).max(CATALOG_TEXT_MAX),
	/** The BLU colour of a team paint; absent when both teams wear `paint`. */
	paintBlu: colourSchema.optional(),
	position: z.enum(EQUIPPED_POSITIONS),
	/** TF2's quality number: 6 Unique, 11 Strange, 5 Unusual and so on. */
	quality: z.number().int().min(0),
	/** Killstreak sheen id. */
	sheen: z.number().int().min(1).optional(),
	/** The name of the `unusual` effect. */
	unusualName: z.string().min(1).max(CATALOG_TEXT_MAX).optional(),
});
export type EquippedItem = z.infer<typeof equippedItemSchema>;

export const playerEquippedSchema = z.object({
	/** Every class with what it wears, in loadout order. All empty for a private backpack. */
	classes: z.record(
		z.enum(TF_CLASSES),
		z.array(equippedItemSchema).max(EQUIPPED_POSITIONS.length)
	),
	/** When the backpack was read from Steam. */
	fetchedAt: z.iso.datetime(),
	/**
	 * True when nothing can be shown: the Steam backpack is private, or the
	 * player keeps their titan.tf profile or inventory private.
	 */
	private: z.boolean(),
	/** True when Steam could not be asked just now and this is an older read. */
	stale: z.boolean(),
	steamId: steamId64Schema,
});
export type PlayerEquipped = z.infer<typeof playerEquippedSchema>;

/**
 * `?refresh=true` on the signed-in player's own read asks Steam again unless
 * the last read is under a minute old. Reads of other players take no
 * refresh: they are answered from the server's copy while it is fresh.
 */
export const ownEquippedQuerySchema = z.strictObject({
	refresh: z.enum(["true", "false"]).optional(),
});
export type OwnEquippedQuery = z.infer<typeof ownEquippedQuerySchema>;

export const equippedParamSchema = z.object({ steamId: steamId64Schema });

/** The loadout items of one class's equipped set, as a saved loadout takes them. */
export function toLoadoutItems(items: readonly EquippedItem[]): LoadoutItem[] {
	return items.map((item) => ({
		defindex: item.defindex,
		slot: item.slot,
		...(item.australium ? { australium: true } : {}),
		...(item.festive ? { festive: true } : {}),
		...(item.paint === undefined ? {} : { paint: item.paint }),
		...(item.style === undefined ? {} : { style: item.style }),
		...(item.unusual === undefined ? {} : { unusual: item.unusual }),
	}));
}

/* ---------------------------------- errors --------------------------------- */

/**
 * The codes these routes answer besides hype's common ones (VALIDATION_ERROR,
 * UNAUTHORIZED, NOT_FOUND, RATE_LIMITED). A wait puts `retryAt` in details
 * and a Retry-After header on the answer.
 */
export const TF2_STEAM_ERROR_CODES = [
	/** 404: the routes are switched off (TF2_STEAM_API_ENABLED). */
	"FEATURE_OFF",
	/** 503: the server has no Steam Web API key, or Steam refused it. */
	"STEAM_NOT_CONFIGURED",
	/** 503: Steam, or the site's own call budget, says wait. */
	"STEAM_RATE_LIMITED",
	/** 502: Steam did not answer, or answered with something unreadable. */
	"STEAM_UNAVAILABLE",
	/** 503: the site's TF2 item data could not be read just now. */
	"TF2_CATALOG_UNAVAILABLE",
	/** 403: the signed-in account has no linked Steam account. */
	"STEAM_ACCOUNT_REQUIRED",
] as const;
export type Tf2SteamErrorCode = (typeof TF2_STEAM_ERROR_CODES)[number];
