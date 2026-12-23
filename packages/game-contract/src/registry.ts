// Contract registry: every event type, counter prefix, XP reason, snapshot
// section and shared tuning is *declared* here (by the foundation or by a domain file under
// ./domains). The backend registers *handlers* for these declarations; the doc
// and SourcePawn generators read the same catalogue.
import { z } from "zod";

import {
	COUNTER_PREFIXES,
	SERVER_SECTIONS,
	SNAPSHOT_SECTIONS,
} from "./catalog";
import { COUNTER_KEY_RE, EVENT_TYPE_RE, SECTION_NAME_RE } from "./common";
import { LIMITS } from "./envelope/limits";
import type { EventClass } from "./envelope/server-trust";

/** Owner of a declaration. */
export const DOMAINS = [
	"foundation",
	"players-chat",
	"economy",
	"items",
	"store",
	"quests-law",
	"challenges-contracts",
	"casino",
	"server-admin",
	"presentation-gamemodes",
	"farm",
	"maps",
] as const;
export type Domain = (typeof DOMAINS)[number];

/* -------------------------------- retention -------------------------------- */

/** How long `GameEvent` rows of a class are kept, and how long their payload survives (§9.7). */
export interface Retention {
	/** Days the row (idempotency key + status + result) is kept. Never < 14. */
	days: number;
	/** Hours the payload/touched/notices are kept (null = as long as the row). */
	payloadHours: number | null;
}

export const RETENTION_BY_CLASS: Readonly<Record<EventClass, Retention>> = {
	admin: { days: 400, payloadHours: null },
	casino: { days: 400, payloadHours: null },
	debug: { days: 14, payloadHours: 24 },
	progress: { days: 30, payloadHours: 24 },
	session: { days: 30, payloadHours: 24 },
	settings: { days: 30, payloadHours: 24 },
	social: { days: 14, payloadHours: null },
	sso: { days: 400, payloadHours: null },
	value: { days: 400, payloadHours: null },
};

/* ---------------------------------- events --------------------------------- */

export interface EventLimits {
	/** Applied events of this type per player and minute (counted on `applied` only). */
	perPlayerPerMinute?: number;
	/** Applied events of this type per server and minute. */
	perServerPerMinute?: number;
}

export interface GameEventDefInput<P extends z.ZodType, R extends z.ZodType> {
	class: EventClass;
	description: string;
	domain: Domain;
	/** Plugins that may emit it (documentation + review). */
	emitters: readonly string[];
	/** A player is waiting for the result: deadline `maxLatencyMs`, plugin uses FailIfOffline. */
	immediate?: boolean;
	limits?: EventLimits;
	/** Unexpected errors are retried this many times, then `rejected INTERNAL`. */
	maxAttempts?: number;
	/** Deadline for immediate types (default 20 s for a player's action, 60 s server scoped). */
	maxLatencyMs?: number;
	/** Oldest payload version still accepted (default = `v`). */
	minV?: number;
	payload: P;
	/** Steam ids inside the payload that must be present on the same server (§5.4). */
	referencedPlayers?: (payload: z.infer<P>) => string[];
	result: R;
	retention?: Retention;
	/** No steamId/sessionId: an event of the server itself (`casino.mapEnd`). */
	serverScoped?: boolean;
	type: string;
	/** Current payload version. */
	v?: number;
}

export interface GameEventDef<
	P extends z.ZodType = z.ZodType,
	R extends z.ZodType = z.ZodType,
> {
	readonly class: EventClass;
	readonly description: string;
	readonly domain: Domain;
	readonly emitters: readonly string[];
	readonly immediate: boolean;
	readonly limits: EventLimits;
	readonly maxAttempts: number;
	/** null when not immediate (no deadline). */
	readonly maxLatencyMs: number | null;
	readonly minV: number;
	readonly payload: P;
	readonly referencedPlayers: ((payload: z.infer<P>) => string[]) | null;
	readonly result: R;
	readonly retention: Retention;
	readonly serverScoped: boolean;
	readonly type: string;
	readonly v: number;
}

/* --------------------------- counters / xp / sections ----------------------- */

export interface CounterPrefixDef {
	readonly allowNegative: boolean;
	/**
	 * Plausibility cap per key: `perMinute × elapsed minutes + burst`, plus a
	 * per wall-clock day cap. `null` = the prefix handler applies its own caps.
	 */
	readonly cap: { burst: number; perDay: number; perMinute: number } | null;
	/**
	 * How many leading parts of a key share one cap (the rest is detail, like
	 * the class, weapon and team of `legend:<id>:<class>:<defindex>:<team>`);
	 * null = every key has its own cap.
	 */
	readonly capParts: ((parts: readonly string[]) => number) | null;
	readonly description: string;
	readonly domain: Domain;
	/** Example keys for the docs. */
	readonly examples: readonly string[];
	/** Keys embed a document id that must belong to the event's user. */
	readonly ownedId: boolean;
	readonly prefix: string;
}

export interface XpReasonDef {
	/** Base milli-XP per wall-clock day and player. */
	readonly capPerDay: number;
	/** Base milli-XP per minute of the counter window (plus one minute of burst). */
	readonly capPerMinute: number;
	readonly description: string;
	readonly domain: Domain;
	readonly reason: string;
}

export type SectionVisibility = "public" | "private";

export interface SectionDef<S extends z.ZodType = z.ZodType> {
	readonly description: string;
	readonly domain: Domain;
	/** Dot-path patterns handlers may patch through `ctx.hot` (`*` = one segment). */
	readonly hotPaths: readonly string[];
	readonly name: string;
	readonly schema: S;
	readonly visibility: SectionVisibility;
}

export interface ServerSectionDef<S extends z.ZodType = z.ZodType> {
	readonly description: string;
	readonly domain: Domain;
	readonly name: string;
	readonly schema: S;
}

/**
 * Integer tuning shared by the server, the docs and the plugins: gen-sp writes
 * every value as `#define TITAN_<NAME>_<KEY>` plus the SourcePawn stocks that
 * implement the same formula as the TypeScript next to it, gen-docs lists the
 * values in the domain reference.
 */
export interface TuningDef {
	readonly description: string;
	readonly domain: Domain;
	/** Constant group, upper snake case (`MISSION_SCALE`). */
	readonly name: string;
	/** SourcePawn stocks appended to the domain include ("" = none). */
	readonly sourcepawn: string;
	readonly values: Readonly<Record<string, number>>;
}

/* -------------------------------- catalogue -------------------------------- */

export interface Catalogue {
	counterPrefixes: Map<string, CounterPrefixDef>;
	events: Map<string, GameEventDef>;
	sections: Map<string, SectionDef>;
	serverSections: Map<string, ServerSectionDef>;
	tunings: Map<string, TuningDef>;
	xpReasons: Map<string, XpReasonDef>;
}

/** Everything declared so far (filled at import time of `@hype/game-contract`). */
export const catalogue: Catalogue = {
	counterPrefixes: new Map(),
	events: new Map(),
	sections: new Map(),
	serverSections: new Map(),
	tunings: new Map(),
	xpReasons: new Map(),
};

const PREFIX_RE = /^[a-z]+$/;
const XP_REASON_RE = /^[A-Za-z0-9_-]{1,64}$/;

class ContractError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ContractError";
	}
}

function claim<T>(map: Map<string, T>, key: string, value: T, what: string) {
	if (map.has(key)) {
		throw new ContractError(`${what} "${key}" is declared twice`);
	}
	map.set(key, value);
}

/** Declare an event type. Returns the typed definition used by `registerEvent`. */
export function defineEvent<P extends z.ZodType, R extends z.ZodType>(
	input: GameEventDefInput<P, R>
): GameEventDef<P, R> {
	if (!EVENT_TYPE_RE.test(input.type)) {
		throw new ContractError(`Invalid event type "${input.type}"`);
	}
	const v = input.v ?? 1;
	const immediate = input.immediate ?? false;
	const defaultLatencyMs = input.serverScoped
		? LIMITS.defaultMaxLatencyMs
		: LIMITS.playerMaxLatencyMs;
	const def: GameEventDef<P, R> = {
		class: input.class,
		description: input.description,
		domain: input.domain,
		emitters: input.emitters,
		immediate,
		limits: input.limits ?? {},
		maxAttempts: input.maxAttempts ?? LIMITS.defaultMaxAttempts,
		maxLatencyMs: immediate ? (input.maxLatencyMs ?? defaultLatencyMs) : null,
		minV: input.minV ?? v,
		payload: input.payload,
		referencedPlayers: input.referencedPlayers ?? null,
		result: input.result,
		retention: input.retention ?? RETENTION_BY_CLASS[input.class],
		serverScoped: input.serverScoped ?? false,
		type: input.type,
		v,
	};
	if (def.retention.days < LIMITS.idempotencyRetentionDays) {
		throw new ContractError(
			`${input.type}: retention must be >= ${LIMITS.idempotencyRetentionDays} days`
		);
	}
	claim(catalogue.events, def.type, def as GameEventDef, "Event type");
	return def;
}

export function defineCounterPrefix(input: {
	allowNegative?: boolean;
	cap?: CounterPrefixDef["cap"];
	capParts?: CounterPrefixDef["capParts"];
	description: string;
	domain: Domain;
	examples: readonly string[];
	ownedId?: boolean;
	prefix: string;
}): CounterPrefixDef {
	if (!PREFIX_RE.test(input.prefix)) {
		throw new ContractError(`Invalid counter prefix "${input.prefix}"`);
	}
	for (const example of input.examples) {
		if (!(COUNTER_KEY_RE.test(example) && example.startsWith(input.prefix))) {
			throw new ContractError(`Invalid example key "${example}"`);
		}
	}
	const owner = (COUNTER_PREFIXES as Record<string, Domain>)[input.prefix];
	if (owner !== input.domain) {
		throw new ContractError(
			`Counter prefix "${input.prefix}" is owned by ${owner ?? "nobody (add it to catalog.ts first)"}`
		);
	}
	const def: CounterPrefixDef = {
		allowNegative: input.allowNegative ?? false,
		cap: input.cap ?? null,
		capParts: input.capParts ?? null,
		description: input.description,
		domain: input.domain,
		examples: input.examples,
		ownedId: input.ownedId ?? false,
		prefix: input.prefix,
	};
	claim(catalogue.counterPrefixes, def.prefix, def, "Counter prefix");
	return def;
}

/** Milli-XP per XP: XP reason caps and awards are counted in milli-XP. */
export const XP_MILLI = 1000;

export function defineXpReason(input: {
	capPerDay: number;
	capPerMinute: number;
	description: string;
	domain: Domain;
	reason: string;
}): XpReasonDef {
	if (!XP_REASON_RE.test(input.reason)) {
		throw new ContractError(`Invalid XP reason "${input.reason}"`);
	}
	const def: XpReasonDef = { ...input };
	claim(catalogue.xpReasons, def.reason, def, "XP reason");
	return def;
}

/**
 * Plausibility caps of one XP reason: awards per minute of counter window
 * (plus one minute of burst) and awards per wall-clock day.
 */
export interface XpReasonRate {
	/** Text after "Base <xp> XP" in the description (e.g. " (100 milli-XP)"). */
	baseNote?: string;
	description: string;
	perDay: number;
	perMinute: number;
}

/**
 * Declare one XP reason per key of `base` (base XP per award), in key order:
 * caps are the base in milli-XP times the reason's rates (the daily cap at
 * most 1e9), and the description ends with "Base <xp> XP.".
 */
export function defineXpReasons<R extends string>(
	domain: Domain,
	base: Readonly<Record<R, number>>,
	rates: Readonly<Record<R, XpReasonRate>>
): Record<R, XpReasonDef> {
	return Object.fromEntries(
		(Object.keys(base) as R[]).map((reason) => {
			const milli = Math.ceil(base[reason] * XP_MILLI);
			const rate = rates[reason];
			return [
				reason,
				defineXpReason({
					capPerDay: Math.min(milli * rate.perDay, 1_000_000_000),
					capPerMinute: milli * rate.perMinute,
					description: `${rate.description} Base ${base[reason]} XP${rate.baseNote ?? ""}.`,
					domain,
					reason,
				}),
			];
		})
	) as Record<R, XpReasonDef>;
}

export function defineSection<S extends z.ZodType>(input: {
	description: string;
	domain: Domain;
	hotPaths?: readonly string[];
	name: string;
	schema: S;
	visibility: SectionVisibility;
}): SectionDef<S> {
	if (!SECTION_NAME_RE.test(input.name)) {
		throw new ContractError(`Invalid section name "${input.name}"`);
	}
	const reserved = (
		SNAPSHOT_SECTIONS as Record<
			string,
			{ hotPaths: readonly string[]; owner: Domain; visibility: string }
		>
	)[input.name];
	if (!reserved || reserved.owner !== input.domain) {
		throw new ContractError(
			`Section "${input.name}" is owned by ${reserved?.owner ?? "nobody (add it to catalog.ts first)"}`
		);
	}
	if (reserved.visibility !== input.visibility) {
		throw new ContractError(
			`Section "${input.name}" must be ${reserved.visibility}`
		);
	}
	const def: SectionDef<S> = {
		...input,
		hotPaths: input.hotPaths ?? reserved.hotPaths,
	};
	claim(catalogue.sections, def.name, def as SectionDef, "Section");
	return def;
}

export function defineServerSection<S extends z.ZodType>(input: {
	description: string;
	domain: Domain;
	name: string;
	schema: S;
}): ServerSectionDef<S> {
	if (!SECTION_NAME_RE.test(input.name)) {
		throw new ContractError(`Invalid server section name "${input.name}"`);
	}
	const owner = (SERVER_SECTIONS as Record<string, Domain>)[input.name];
	if (owner !== input.domain) {
		throw new ContractError(
			`Server section "${input.name}" is owned by ${owner ?? "nobody (add it to catalog.ts first)"}`
		);
	}
	const def: ServerSectionDef<S> = { ...input };
	claim(
		catalogue.serverSections,
		def.name,
		def as ServerSectionDef,
		"Server section"
	);
	return def;
}

const TUNING_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const TUNING_KEY_RE = /^[a-z][A-Za-z0-9]*$/;

/** Declare integer tuning shared with the plugins (see `TuningDef`). */
export function defineTuning(input: {
	description: string;
	domain: Domain;
	name: string;
	sourcepawn?: string;
	values: Readonly<Record<string, number>>;
}): TuningDef {
	if (!TUNING_NAME_RE.test(input.name)) {
		throw new ContractError(`Invalid tuning name "${input.name}"`);
	}
	for (const [key, value] of Object.entries(input.values)) {
		if (!(TUNING_KEY_RE.test(key) && Number.isSafeInteger(value))) {
			throw new ContractError(
				`Tuning ${input.name}.${key} must be a camelCase key with an integer value`
			);
		}
	}
	const def: TuningDef = { ...input, sourcepawn: input.sourcepawn ?? "" };
	claim(catalogue.tunings, def.name, def, "Tuning");
	return def;
}

/** True when `path` matches one of the patterns (`*` = exactly one segment). */
export function matchesPathPattern(
	path: string,
	patterns: readonly string[]
): boolean {
	const parts = path.split(".");
	return patterns.some((pattern) => {
		const want = pattern.split(".");
		return (
			want.length === parts.length &&
			want.every((seg, i) => seg === "*" || seg === parts[i])
		);
	});
}

/** Event catalogue as served to the plugin (bootstrap `api.events`). */
export function eventCatalogueForPlugin() {
	return Object.fromEntries(
		[...catalogue.events.values()]
			.sort((a, b) => a.type.localeCompare(b.type))
			.map((d) => [
				d.type,
				{
					class: d.class,
					immediate: d.immediate,
					maxLatencyMs: d.maxLatencyMs,
					serverScoped: d.serverScoped,
					v: d.v,
				},
			])
	);
}

/** Generic empty result for event types that return nothing. */
export const EmptyResult = z.object({}).strict();
