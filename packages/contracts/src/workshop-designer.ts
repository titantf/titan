/**
 * The Item Designer (`/workshop/designer`): the registry of the items a
 * player can make on the site, their limits, and how the game stores each
 * one. Shared by the web designer, the upload and submission routes and the
 * docs. No zod: client components read it as plain data.
 *
 * How the game reads these items (plugins `titan-chat`, `titan-effects`):
 * the store item's `function` holds a hex colour (Name Tag, Chat Dye),
 * `red,blu` hexes (Name Dye), a sound file's base name (the sound kinds) or
 * `<sound>,<loop seconds>` (Dispenser Theme). Sounds are MP3 files at
 * `Titan2.1/Content/Items/<slot>/<function>.mp3` in the content pack. The
 * eight text item types use `#RRGGBB|<text>` (`./item-effects`).
 *
 * The kinds themselves are in `./workshop-designer-kinds`, name tag text in
 * `./workshop-tags`, the text kinds' rules in `./workshop-text`, the wire
 * types in `./workshop-designs`.
 */
import { composeEffectFunction } from "./item-effect-functions";
import type { DesignerKind, DesignerKindId } from "./workshop-designer-kinds";
import { DESIGNER_KINDS } from "./workshop-designer-kinds";

export {
	DESIGNER_KIND_IDS,
	DESIGNER_KINDS,
	type DesignerKind,
	type DesignerKindId,
	type DesignerNeeds,
} from "./workshop-designer-kinds";

const KIND_BY_ID = new Map(DESIGNER_KINDS.map((k) => [k.id, k]));
const KIND_BY_ITEM_TYPE = new Map(DESIGNER_KINDS.map((k) => [k.itemType, k]));

export const isDesignerKindId = (value: unknown): value is DesignerKindId =>
	typeof value === "string" && KIND_BY_ID.has(value as DesignerKindId);

/** The kind with this id (throws on an unknown id: callers validate first). */
export function designerKind(id: DesignerKindId): DesignerKind {
	const kind = KIND_BY_ID.get(id);
	if (!kind) {
		throw new Error(`Unknown designer kind "${id}"`);
	}
	return kind;
}

/** The kind a workshop item type belongs to, or null ("Others", trails…). */
export const designerKindForItemType = (
	itemType: string
): DesignerKind | null => KIND_BY_ITEM_TYPE.get(itemType) ?? null;

export const isSoundKind = (kind: DesignerKind): boolean =>
	kind.needs === "sound";

/** The eight kinds that are one line of text and a colour. */
export const isTextKind = (kind: DesignerKind): boolean =>
	kind.needs === "text";

/* --------------------------------- sounds --------------------------------- */

/** TF2 plays 44.1, 22.05 and 11.025 kHz only (a 48 kHz file is silent). */
export const SOUND_RATE_SHORT = 44_100;
export const SOUND_RATE_LONG = 22_050;
export const SOUND_RATES = [SOUND_RATE_SHORT, SOUND_RATE_LONG] as const;
/** Clips up to this long are written at 44.1 kHz, longer ones at 22.05 kHz. */
export const SOUND_SHORT_MAX_SECONDS = 10;
/** Shortest window the designer lets a player cut. */
export const SOUND_MIN_SECONDS = 0.3;
/** Longest clip of any kind. */
export const SOUND_MAX_SECONDS = Math.max(
	...DESIGNER_KINDS.map((k) => k.maxSeconds ?? 0)
);
/** Slack the upload validator allows over a maximum (rounding of a cut). */
export const SOUND_TOLERANCE_MS = 50;

/** Sample rate the designer writes a clip of `seconds` at. */
export const outputSampleRate = (seconds: number): number =>
	seconds <= SOUND_SHORT_MAX_SECONDS ? SOUND_RATE_SHORT : SOUND_RATE_LONG;

/** Largest audio file a player may choose to cut from (checked in the browser). */
export const SOURCE_FILE_MAX_BYTES = 30 * 1024 * 1024;

/** `POST /api/workshop/uploads/audio`: the cut WAV, at most this many bytes. */
export const AUDIO_UPLOAD_MAX_BYTES = 1536 * 1024;
/** Body limit of the upload route: the WAV plus the multipart envelope. */
export const AUDIO_UPLOAD_BODY_LIMIT = AUDIO_UPLOAD_MAX_BYTES + 64 * 1024;
export const AUDIO_UPLOAD_PATH = "/api/workshop/uploads/audio";
/** Uploads a player may send per hour. */
export const AUDIO_UPLOADS_PER_HOUR = 10;
/** Uploads a player may hold that no submission uses yet (the oldest goes). */
export const UNATTACHED_UPLOAD_CAP = 5;
/** An upload no submission uses is deleted after this many hours. */
export const UNATTACHED_UPLOAD_TTL_HOURS = 24;

/** The `#` in front of a colour. */
const LEADING_HASH = /^#/u;
const NOT_SAFE = /[^A-Za-z0-9]+/gu;
const EDGE_UNDERSCORES = /^_+|_+$/gu;
const COMBINING_MARKS = /\p{M}/gu;

/**
 * File name (and store item `function`) of an accepted sound: letters,
 * digits and `_` only, at most 64 characters (`Voice_IsSafeName` in
 * titan-effects). The `ws_` prefix keeps it from reading as a number: the
 * taunt code treats the numbers 1425 to 1427 as the old disco items.
 */
export function soundFunctionName(itemName: string, uploadId: string): string {
	const slug = itemName
		.normalize("NFKD")
		.replace(COMBINING_MARKS, "")
		.replace(NOT_SAFE, "_")
		.replace(EDGE_UNDERSCORES, "")
		.toLowerCase()
		.slice(0, 40)
		.replace(EDGE_UNDERSCORES, "");
	const suffix = uploadId.replace(NOT_SAFE, "").slice(-6).toLowerCase();
	return slug ? `ws_${slug}_${suffix}` : `ws_${suffix}`;
}

/** Loop seconds of a Dispenser Theme: the clip's length, two decimals. */
export const loopSeconds = (durationMs: number): string =>
	(durationMs / 1000).toFixed(2);

/** Where staff put an accepted sound in the content pack. */
export function gameSoundFile(
	kind: DesignerKind,
	soundName: string
): { fileName: string; folder: string } {
	return {
		fileName: `${soundName}.mp3`,
		folder: `Titan2.1/Content/Items/${kind.slot ?? ""}/`,
	};
}

/* ------------------------------- the design ------------------------------- */

/** What a design holds for the game, per kind (unused parts stay empty). */
export interface DesignValues {
	/** The one colour of a Name Tag, a Chat Dye or a text kind. */
	color?: string;
	/** Length of the attached sound. */
	durationMs?: number;
	dyeBlu?: string;
	dyeRed?: string;
	/** File name of the attached sound without `.mp3`. */
	soundName?: string;
	/** The line of a text kind (a template keeps its `{name}`). */
	text?: string;
}

/**
 * The store item's `function` for a design: what staff copy into the item.
 * - Name Tag, Chat Dye: `<hex>`.
 * - Name Dye: `<red>,<blu>`: the game reads RED first
 *   (`titan-chat/cache.sp`). The workshop wrote `blu,red` until 1 Dec 2026.
 * - The eight text kinds: the game's `#RRGGBB|<text>` (upper-case colour;
 *   split at the first `|`, so a Prefix Divider may itself be a `|`).
 * - Sounds: `<sound>`; Dispenser Theme: `<sound>,<loop seconds>`.
 */
export function designFunction(kind: DesignerKind, d: DesignValues): string {
	switch (kind.needs) {
		case "tag":
		case "color":
			return d.color ?? "";
		case "team-colors":
			return `${d.dyeRed ?? ""},${d.dyeBlu ?? ""}`;
		case "text":
			return composeEffectFunction({
				color: d.color
					? `#${d.color.replace(LEADING_HASH, "").toUpperCase()}`
					: "",
				text: d.text ?? "",
			});
		default: {
			if (!d.soundName) {
				return "";
			}
			return kind.loop
				? `${d.soundName},${loopSeconds(d.durationMs ?? 0)}`
				: d.soundName;
		}
	}
}
