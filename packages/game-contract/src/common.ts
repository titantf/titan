// Shared primitives of the game API contract (no server or plugin code here).
import { z } from "zod";

/** Lowest / highest SteamID64 of an individual account in the public universe. */
// BigInt() calls, not literals: the web app compiles to ES2017.
export const STEAMID64_MIN = BigInt("76561197960265729");
export const STEAMID64_MAX = BigInt("76561202255233023");

const STEAMID64_RE = /^7656\d{13}$/;

/** True for an individual, public-universe SteamID64 (`76561197960265729` … `76561202255233023`). */
export function isIndividualSteamId64(value: string): boolean {
	if (!STEAMID64_RE.test(value)) {
		return false;
	}
	const id = BigInt(value);
	return id >= STEAMID64_MIN && id <= STEAMID64_MAX;
}

/** SteamID64 string of an individual account (public universe). */
export const SteamId64 = z
	.string()
	.refine(isIndividualSteamId64, "Invalid SteamID64");
export type SteamId64 = z.infer<typeof SteamId64>;

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Lower-case RFC 4122 UUID (the plugin generates v4). */
export const Uuid = z.string().regex(UUID_RE, "Invalid UUID");
export type Uuid = z.infer<typeof Uuid>;

const EVENT_ID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}:[1-9]\d{0,15}$/;

/** `<installId>:<seq>`: deterministic idempotency key of an event (and of a session). */
export const EventId = z.string().regex(EVENT_ID_RE, "Invalid event id");
export type EventId = z.infer<typeof EventId>;

/** Build `<installId>:<seq>`. */
export const makeEventId = (installId: string, seq: number): string =>
	`${installId}:${seq}`;

/** Split `<installId>:<seq>` (null when malformed). */
export function parseEventId(
	id: string
): { installId: string; seq: number } | null {
	if (!EVENT_ID_RE.test(id)) {
		return null;
	}
	const at = id.lastIndexOf(":");
	return { installId: id.slice(0, at), seq: Number(id.slice(at + 1)) };
}

/** Unix seconds (int). */
/** Upper bound of `UnixSeconds` (2100-01-01T00:00:00Z). */
export const UNIX_SECONDS_MAX = 4_102_444_800;
export const UnixSeconds = z.number().int().min(0).max(UNIX_SECONDS_MAX);
export type UnixSeconds = z.infer<typeof UnixSeconds>;

/** Positive per-install sequence number (SQLite AUTOINCREMENT). */
export const Seq = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

/** 24-hex Mongo ObjectId string. */
export const ObjectIdString = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/**
 * A player's scoreboard score as the game server has it: any 32-bit number. TF2
 * gives points for damage, so an x1000 mission passes 2,000,000 in a few hours,
 * and a row over the limit is refused whole (titantf/titan#6249).
 */
export const ScoreboardScore = z
	.number()
	.int()
	.min(-2_147_483_648)
	.max(2_147_483_647)
	.default(0);

/** Integer credit cents (credits are stored in cents). */
export const Cents = z.number().int().min(0).max(1_000_000_000_000);

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips control bytes on purpose
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** The first half of a character of two units (an emoji) at the end. */
const HALF_CHARACTER_RE = /[\uD800-\uDBFF]$/;

/**
 * At most `max` characters, never half an emoji: the JSON reader of the game
 * servers refuses a whole answer with half a character in it.
 */
export const cutText = (text: string, max: number): string =>
	text.length > max ? text.slice(0, max).replace(HALF_CHARACTER_RE, "") : text;

/**
 * Same normalisation as the server's `cleanText` (NFC, control bytes removed,
 * trimmed, cut to `max` characters). Raw input may be up to 4× `max` long.
 */
export const cleanString = (max: number) =>
	z
		.string()
		.max(max * 4)
		.transform((s) => s.normalize("NFC").replace(CONTROL_RE, "").trim())
		.transform((s) => cutText(s, max));

const STYLED_STRIP_RE =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strips control bytes on purpose
	/\u0007(?![0-9a-fA-F]{6})|\u0008(?![0-9a-fA-F]{8})|[\u0000\u0002-\u0006\u0009-\u001F\u007F]/g;

/**
 * A chat line as a game server's chat formatter drew it (cross-server chat,
 * titantf/titan#813): only the SayText2 colour codes \x01 (reset),
 * \x07RRGGBB and \x08RRGGBBAA stay; every other control byte, and a colour
 * byte without its full hex digits, is removed. Cut to `max` characters.
 */
export const cleanStyledText = (text: string, max: number): string =>
	cutText(text.normalize("NFC").replace(STYLED_STRIP_RE, "").trim(), max);

/** Optional styled chat line (`cleanStyledText`) that defaults to "". */
export const styledText = (max: number) =>
	z
		.string()
		.max(max * 4)
		.transform((s) => cleanStyledText(s, max))
		.default("");

/** Optional bounded text that defaults to "". */
export const optionalText = (max: number) => cleanString(max).default("");

/** Event type grammar, e.g. `items.equip`, `store.cart.add`. */
export const EVENT_TYPE_RE = /^[a-z]+(\.[a-zA-Z]+){1,3}$/;

/**
 * Hot-counter key grammar, e.g. `xp:kill`, `quest:6717…`, `contract:<run>:<task>`,
 * `legend:do:<legendId>:<code>:<class>:<defindex>:<team>` (at most 6 parts after
 * the prefix; titan-api/pure.sp IsValidCounterKey has the same limit).
 */
export const COUNTER_KEY_RE = /^[a-z]+(:[A-Za-z0-9_-]{1,64}){0,6}$/;

/** Snapshot / server section name grammar. */
export const SECTION_NAME_RE = /^[a-z][a-zA-Z0-9]{0,31}$/;

/** Dot path inside a snapshot section (`wallet.credits`, `quests.items.2.progress`). */
export const DOT_PATH_RE = /^[a-z][a-zA-Z0-9]*(\.[A-Za-z0-9_-]+){0,8}$/;

export const CounterKey = z.string().regex(COUNTER_KEY_RE, "Invalid key");

/**
 * Object shape with the same schema under every key of `keys` (one field per
 * TF2 class, per attachment point, per holiday…), for `z.object(...)`.
 */
export const keyedShape = <K extends string, S extends z.ZodType>(
	keys: readonly K[],
	schema: S
): Record<K, S> =>
	Object.fromEntries(keys.map((key) => [key, schema])) as Record<K, S>;
