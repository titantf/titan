// Shapes every TF2 creation kind shares: classes, kinds, visibility, share
// slugs, names, paging limits, save state and the error codes of the area.
// The server, the database model and the clients import these, so each shape
// is written once. Ids and the plain-text rule are those of every TF2 area
// (../tf2-shared).

import { z } from "zod";

import { plainTextSchema } from "../tf2-shared/plain-text";

/**
 * TF2's nine classes. The same list, in the same order, as `TF_CLASSES` in
 * `@hype/game-contract/law` (contracts depend on zod only, so it cannot be
 * imported here); the server's tf2 creations tests pin the two equal.
 */
export const TF_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
export const tfClassSchema = z.enum(TF_CLASSES);
export type TfClass = z.infer<typeof tfClassSchema>;

/** public: listed and readable by anyone. unlisted: readable by slug only. private: owner only. */
export const VISIBILITIES = ["public", "unlisted", "private"] as const;
export const visibilitySchema = z.enum(VISIBILITIES);
export type Visibility = z.infer<typeof visibilitySchema>;

/** The kinds the server stores. A kind is added with its contract, routes and screens. */
export const CREATION_KINDS = ["loadout"] as const;
export const creationKindSchema = z.enum(CREATION_KINDS);
export type CreationKind = z.infer<typeof creationKindSchema>;

export const SLUG_ALPHABET =
	"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const SLUG_LENGTH = 10;
/** A share slug: random, unguessable, URL safe. */
export const slugSchema = z
	.string()
	.regex(new RegExp(`^[0-9A-Za-z]{${SLUG_LENGTH}}$`, "u"), "Not a share slug");

export const NAME_MAX_LENGTH = 80;

/**
 * A creation's title: trimmed, 1 to NAME_MAX_LENGTH characters, one line of
 * plain text (no HTML tag, no control character).
 */
export const creationNameSchema = plainTextSchema(NAME_MAX_LENGTH, {
	min: 1,
	singleLine: true,
});

/**
 * Cursor page sizes of every creation list (`?cursor=&limit=`, answered as
 * `CursorPage` from `@hype/contracts/pagination`). Smaller than the platform
 * maximum: a row carries a payload preview.
 */
export const CREATION_PAGE_DEFAULT = 24;
export const CREATION_PAGE_MAX = 48;

/** new: newest first. saves: most saved first. */
export const BROWSE_SORTS = ["new", "saves"] as const;
export const browseSortSchema = z.enum(BROWSE_SORTS);
export type BrowseSort = z.infer<typeof browseSortSchema>;

/** One problem in a request, its path dotted from the request body ("payload.items.0.slot"). */
export const issueSchema = z.object({
	message: z.string(),
	path: z.string(),
});
export type Issue = z.infer<typeof issueSchema>;

/** Most documents of one kind a user can keep in their saved list. */
export const MAX_SAVES_PER_KIND = 1000;

/** `PUT|DELETE …/:slug/save` answer. */
export const saveStateSchema = z.object({
	saveCount: z.number().int().min(0),
	saved: z.boolean(),
});
export type SaveState = z.infer<typeof saveStateSchema>;

/**
 * Error codes of the creations area besides the platform ones
 * (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `INVALID_CURSOR`).
 * - `CREATION_QUOTA_EXCEEDED` (409): the owner keeps the most of this kind.
 * - `SAVED_LIST_FULL` (409): the saved list of this kind is full.
 * - `OWN_CREATION` (403): your own creation is in your list already; only
 *   other people's can be saved.
 * - `NAME_NOT_ALLOWED` (400): the name holds a word the site does not show.
 * - `LOADOUT_ITEMS_INVALID` (400): the item catalog refused items;
 *   `details.issues` lists them as `Issue`s.
 * - `TF2_CATALOG_UNAVAILABLE` (503): the server cannot read the item catalog.
 */
export const TF2_CREATION_ERROR_CODES = [
	"CREATION_QUOTA_EXCEEDED",
	"SAVED_LIST_FULL",
	"OWN_CREATION",
	"NAME_NOT_ALLOWED",
	"LOADOUT_ITEMS_INVALID",
	"TF2_CATALOG_UNAVAILABLE",
] as const;
export type Tf2CreationErrorCode = (typeof TF2_CREATION_ERROR_CODES)[number];

/** Where the server mounts the creation routes; each kind adds its `path`. */
export const TF2_CREATIONS_API_PATH = "/api/tf2/creations";
