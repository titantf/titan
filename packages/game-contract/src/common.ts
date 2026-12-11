// Shared primitives of the game API contract (no server or plugin code here).
import { z } from "zod";

/** Lowest / highest SteamID64 of an individual account in the public universe. */
export const STEAMID64_MIN = 76_561_197_960_265_729n;
export const STEAMID64_MAX = 76_561_202_255_233_023n;

const STEAMID64_RE = /^7656\d{13}$/u;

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
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** Lower-case RFC 4122 UUID (the plugin generates v4). */
export const Uuid = z.string().regex(UUID_RE, "Invalid UUID");
export type Uuid = z.infer<typeof Uuid>;

const EVENT_ID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}:[1-9]\d{0,15}$/u;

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
export const ObjectIdString = z
	.string()
	.regex(/^[a-f0-9]{24}$/iu, "Invalid id");

/** Integer credit cents (credits are stored in cents). */
export const Cents = z.number().int().min(0).max(1_000_000_000_000);

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips control bytes on purpose
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;

/**
 * Same normalisation as the server's `cleanText` (NFC, control bytes removed,
 * trimmed, cut to `max` characters). Raw input may be up to 4× `max` long.
 */
export const cleanString = (max: number) =>
	z
		.string()
		.max(max * 4)
		.transform((s) => s.normalize("NFC").replace(CONTROL_RE, "").trim())
		.transform((s) => s.slice(0, max));

/** Optional bounded text that defaults to "". */
export const optionalText = (max: number) => cleanString(max).default("");

/** Event type grammar, e.g. `items.equip`, `store.cart.add`. */
export const EVENT_TYPE_RE = /^[a-z]+(?:\.[a-zA-Z]+){1,3}$/u;

/** Hot-counter key grammar, e.g. `xp:kill`, `quest:6717…`, `contract:<run>:<task>`. */
export const COUNTER_KEY_RE = /^[a-z]+(?::[A-Za-z0-9_-]{1,64}){0,3}$/u;

/** Snapshot / server section name grammar. */
export const SECTION_NAME_RE = /^[a-z][a-zA-Z0-9]{0,31}$/u;

/** Dot path inside a snapshot section (`wallet.credits`, `quests.items.2.progress`). */
export const DOT_PATH_RE = /^[a-z][a-zA-Z0-9]*(?:\.[A-Za-z0-9_-]+){0,8}$/u;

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
