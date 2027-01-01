// Handler registry of the game API (ARCHITECTURE.md §11.1). Domains declare
// their types in `@hype/game-contract` and register the server-side behaviour
// here from `services/game/<domain>/index.ts#register()`:
//
//   registerEvent(def, handler)                 event type → effect (runs in the event transaction)
//   registerCounterPrefix(prefix, handler)      hot-counter prefix → effect (inside counters.delta)
//   registerSnapshotSection(name, { load })     player snapshot section (deterministic loader)
//   registerServerSection(name, { load })       bootstrap section
//   registerRevWatch({ collection, sections })  change-stream → section rev bumps
//   registerPlausibilityHook(type, hook)        extra pre-transaction checks for a type ("*" = all)
//
// `registerGameEventHandler` and `registerSnapshotContributor` are aliases with
// the names used in the work-package brief.
import {
	catalogue,
	type GameEventDef,
	isSectionName,
	type SectionName,
} from "@hype/game-contract";
import type { z } from "zod";

import type { TeamReports } from "./batch-teams";
import type { EventParts } from "./batch-times";
import type { EarlyAnswers } from "./early-reads";
import type { PlayerState } from "./player-state";
import type { RewardKernel } from "./rewards";
import type {
	BudgetField,
	ClientSession,
	GameProfile,
	GameServerCtx,
	HotValue,
	InstallCtx,
	ObjectId,
} from "./types";

/* ---------------------------------- ctx ----------------------------------- */

/** Everything a handler may use. Created fresh for every transaction attempt. */
export interface EventCtx {
	/** Run after the transaction committed (Discord, notifications, HTTP). Never inside. */
	afterCommit: (fn: () => Promise<void> | void) => void;
	/** Merge audit fields into the stored `GameEvent.extra`. */
	audit: (fields: Record<string, unknown>) => void;
	/** Count value flow against the server's hourly budget (§9.2). The kernel calls it for grants. */
	budget: (field: BudgetField, amount: number) => void;
	/** What was looked up just before the transaction (./early-reads.ts). */
	readonly early?: EarlyAnswers;
	readonly eventId: string;
	readonly gameEventId: ObjectId;
	/** Report a small changed value (`wallet.credits`); must match a section's hot paths (§12). */
	hot: (steamId: string, path: string, value: HotValue) => void;
	readonly install: InstallCtx;
	/** Does the batch say that the player left the server after this event? */
	readonly leavesLater?: (steamId: string) => boolean;
	/**
	 * Ledger reference of value changes (`{ type: "GameEvent", id: gameEventId }`
	 * when unset). Set by website actions run through `runSiteAction`.
	 */
	readonly ledgerRef?: { id: ObjectId; type: string };
	/** Player-visible notice delivered in the batch response (`TitanAPI_OnNotice`). */
	notice: (steamId: string | null, kind: string, data: unknown) => void;
	readonly occurredAt: Date;
	/**
	 * Where the handler runs: a game event (default) or a website action
	 * (`runSiteAction`: no game server, no server-local boosts).
	 */
	readonly origin?: "game" | "site";
	/** Told how long the parts of the event took (the batch's log line). */
	readonly parts?: EventParts;
	/** Profile of the acting player (non-null for player events). */
	readonly profile: GameProfile | null;
	readonly receivedAt: Date;
	/** Throw `rejected <code>` (aborts the transaction; the event is stored as rejected). */
	reject: (code: string, message?: string) => never;
	/** Throw `retry <code>` (aborts; nothing stored; the plugin backs off). */
	retry: (code: string, retryAfterMs?: number) => never;
	/** Reward kernel (§10.5). Every grant goes through it. */
	readonly rewards: RewardKernel;
	readonly server: GameServerCtx;
	/** The event transaction. Every Mongoose call joins it (ambient), passing it is still preferred. */
	readonly session: ClientSession;
	readonly sessionId: string | null;
	readonly steamId: string | null;
	/** Team changes that came in the same batch; the live player list may not have them yet. */
	readonly teamReports?: TeamReports;
	/** Sections whose rev must be bumped after commit (changes `hot` cannot express). */
	touch: (steamId: string, ...sections: SectionName[]) => void;
	readonly type: string;
	readonly userId: ObjectId | null;
}

/* --------------------------------- events --------------------------------- */

export type EventHandler<P extends z.ZodType, R extends z.ZodType> = (
	ctx: EventCtx,
	payload: z.infer<P>,
	session: ClientSession
) => Promise<z.input<R>>;

export interface RegisteredEvent {
	def: GameEventDef;
	handler: EventHandler<z.ZodType, z.ZodType>;
}

const events = new Map<string, RegisteredEvent>();

class RegistryError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RegistryError";
	}
}

/** Register the server effect of a contract event type. One handler per type. */
export function registerEvent<P extends z.ZodType, R extends z.ZodType>(
	def: GameEventDef<P, R>,
	handler: EventHandler<P, R>
): void {
	if (catalogue.events.get(def.type) !== (def as unknown as GameEventDef)) {
		throw new RegistryError(
			`registerEvent(${def.type}): not the contract's definition`
		);
	}
	if (events.has(def.type)) {
		throw new RegistryError(`registerEvent(${def.type}): already registered`);
	}
	events.set(def.type, {
		def: def as unknown as GameEventDef,
		handler: handler as unknown as EventHandler<z.ZodType, z.ZodType>,
	});
}

/**
 * Alias of `registerEvent` keyed by type name. `schema` (optional) must be the
 * contract's payload schema; it exists so call sites can state what they parse.
 */
export function registerGameEventHandler<P extends z.ZodType>(
	type: string,
	schema: P | null,
	handler: (
		ctx: EventCtx,
		payload: z.infer<P>,
		session: ClientSession
	) => Promise<unknown>
): void {
	const def = catalogue.events.get(type);
	if (!def) {
		throw new RegistryError(
			`registerGameEventHandler(${type}): declare it in @hype/game-contract first`
		);
	}
	if (schema && schema !== def.payload) {
		throw new RegistryError(
			`registerGameEventHandler(${type}): schema is not the contract's payload schema`
		);
	}
	registerEvent(def, handler as EventHandler<z.ZodType, z.ZodType>);
}

export const getEventHandler = (type: string): RegisteredEvent | undefined =>
	events.get(type);

/** The payload copy a type's `GameEvent` row keeps (applied or terminal). */
export type StoredPayload = (
	payload: Record<string, unknown>
) => Record<string, unknown>;

const storedPayloads = new Map<string, StoredPayload>();

/**
 * Trim what the `GameEvent` rows of an event type keep of its payload (e.g.
 * addresses out of staff texts). The handler still gets the payload as sent.
 */
export function storePayloadAs(
	def: { type: string },
	keep: StoredPayload
): void {
	storedPayloads.set(def.type, keep);
}

/** What the `GameEvent` row of a `type` event keeps of its payload. */
export function storedPayload(
	type: string,
	payload: Record<string, unknown>
): Record<string, unknown> {
	const keep = storedPayloads.get(type);
	return keep ? keep(payload) : payload;
}

/* -------------------------------- counters -------------------------------- */

export interface CounterEntryInput {
	delta: number;
	key: string;
	/** Key segments after the prefix (`quest:abc` → `["abc"]`). */
	parts: string[];
}

/**
 * Counter window handed to prefix handlers: already bounded by the session
 * and its credit cursor (never overlapping an earlier event's window).
 */
export interface CounterWindow {
	/**
	 * Session-cumulative allowance (§9.3 item 5): the part of `delta` still
	 * allowed for `key` at `perMinute` (plus `burst` once per session); the
	 * returned amount is recorded as credited. Absent outside `counters.delta`.
	 */
	allow?: (
		key: string,
		delta: number,
		perMinute: number,
		burst: number
	) => number;
	/** What the same event reports under another prefix, clamped too. */
	entriesOf?: (prefix: string) => readonly CounterEntryInput[];
	from: Date;
	/** When the acting session began, null when it is not known. Set in `counters.delta`. */
	sessionStartedAt?: Date | null;
	/** The player's state row, shared by the whole event (#4610). Set in `counters.delta`. */
	state?: PlayerState;
	to: Date;
	/**
	 * The website checked the play itself and capped it per day (arcade
	 * plays): its amounts are facts, so no pace limit applies. Never set for
	 * what a game server sends.
	 */
	verified?: boolean;
}

export type CounterPrefixHandler = (
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
) => Promise<{ ignored?: string[] } | undefined>;

const counterPrefixes = new Map<string, CounterPrefixHandler>();

export function registerCounterPrefix(
	prefix: string,
	handler: CounterPrefixHandler
): void {
	if (!catalogue.counterPrefixes.has(prefix)) {
		throw new RegistryError(
			`registerCounterPrefix(${prefix}): declare it with defineCounterPrefix first`
		);
	}
	if (counterPrefixes.has(prefix)) {
		throw new RegistryError(
			`registerCounterPrefix(${prefix}): already registered`
		);
	}
	counterPrefixes.set(prefix, handler);
}

export const getCounterPrefixHandler = (prefix: string) =>
	counterPrefixes.get(prefix);

/* -------------------------------- sections -------------------------------- */

export interface SectionLoadCtx {
	profile: GameProfile | null;
	/** The calling server (a section that differs per server, like `roles`, reads it). */
	server: GameServerCtx;
	steamId: string;
	userId: ObjectId | null;
}

/**
 * A fixed body for a server that cannot use the section at all (for example a
 * casino section on a server without the `casino` capability), or `undefined`
 * to load it normally. A fixed body is served to that server on every tier,
 * private or not and without the player's presence, and must not depend on
 * the player: it is what lets the plugin tell "not on this server" from "not
 * allowed" (a private section a server may not read is simply missing).
 */
export type SectionFixedFor = (server: GameServerCtx) => unknown;

export interface RegisteredSection {
	fixedFor?: SectionFixedFor;
	load: (ctx: SectionLoadCtx) => Promise<unknown>;
	name: SectionName;
	schema: z.ZodType;
	visibility: "public" | "private";
}

const sections = new Map<string, RegisteredSection>();

/** Register a player snapshot section loader. Loaders MUST be deterministic. */
export function registerSnapshotSection(
	name: SectionName,
	provider: {
		fixedFor?: SectionFixedFor;
		load: (ctx: SectionLoadCtx) => Promise<unknown>;
		schema?: z.ZodType;
		visibility?: "public" | "private";
	}
): void {
	const def = catalogue.sections.get(name);
	if (!(def && isSectionName(name))) {
		throw new RegistryError(
			`registerSnapshotSection(${name}): declare it with defineSection first`
		);
	}
	if (provider.visibility && provider.visibility !== def.visibility) {
		throw new RegistryError(
			`registerSnapshotSection(${name}): visibility must be ${def.visibility}`
		);
	}
	if (sections.has(name)) {
		throw new RegistryError(
			`registerSnapshotSection(${name}): already registered`
		);
	}
	sections.set(name, {
		...(provider.fixedFor ? { fixedFor: provider.fixedFor } : {}),
		load: provider.load,
		name,
		schema: provider.schema ?? def.schema,
		visibility: def.visibility,
	});
}

/** Alias of `registerSnapshotSection(key, { load: fn })`. */
export function registerSnapshotContributor(
	key: SectionName,
	fn: (ctx: SectionLoadCtx) => Promise<unknown>
): void {
	registerSnapshotSection(key, { load: fn });
}

export const getSnapshotSection = (name: string) => sections.get(name);
export const registeredSnapshotSections = (): RegisteredSection[] =>
	[...sections.values()].sort((a, b) => a.name.localeCompare(b.name));

export interface ServerSectionLoadCtx {
	server: GameServerCtx;
}

export interface RegisteredServerSection {
	load: (ctx: ServerSectionLoadCtx) => Promise<unknown>;
	name: string;
	schema: z.ZodType;
}

const serverSections = new Map<string, RegisteredServerSection>();

export function registerServerSection(
	name: string,
	provider: {
		load: (ctx: ServerSectionLoadCtx) => Promise<unknown>;
		schema?: z.ZodType;
	}
): void {
	const def = catalogue.serverSections.get(name);
	if (!def) {
		throw new RegistryError(
			`registerServerSection(${name}): declare it with defineServerSection first`
		);
	}
	if (serverSections.has(name)) {
		throw new RegistryError(
			`registerServerSection(${name}): already registered`
		);
	}
	serverSections.set(name, {
		load: provider.load,
		name,
		schema: provider.schema ?? def.schema,
	});
}

export const registeredServerSections = (): RegisteredServerSection[] =>
	[...serverSections.values()].sort((a, b) => a.name.localeCompare(b.name));

/* ------------------------------- rev watches ------------------------------ */

export interface RevWatch {
	/**
	 * Also bump the player the document belonged to *before* the change:
	 * deletes (sell-back, a stake in a game, market listing, unequip) and owner
	 * changes (trades). Uses change-stream pre-images, which the watcher
	 * enables on the collection at start.
	 */
	beforeImage?: boolean;
	collection: string;
	/** Only bump when one of these top-level fields changed (updates only). */
	fields?: string[];
	/**
	 * An update that changed nothing but these fields does not bump: values no
	 * section carries, written often (a kept weapon's durability, #1599).
	 */
	ignoreFields?: string[];
	keyOf: (doc: Record<string, unknown>) => {
		steamId?: string;
		userId?: string;
	} | null;
	sections: SectionName[];
}

const revWatches: RevWatch[] = [];

export function registerRevWatch(watch: RevWatch): void {
	for (const s of watch.sections) {
		if (!isSectionName(s)) {
			throw new RegistryError(`registerRevWatch: unknown section ${s}`);
		}
	}
	revWatches.push(watch);
}

export const registeredRevWatches = (): readonly RevWatch[] => revWatches;

/* ------------------------------ plausibility ------------------------------ */

export interface PlausibilityCtx {
	readonly install: InstallCtx;
	readonly occurredAt: Date;
	readonly receivedAt: Date;
	readonly server: GameServerCtx;
	readonly sessionId: string | null;
	readonly steamId: string | null;
	readonly type: string;
}

/**
 * Extra pre-transaction check. Throw `GameRejection` (permanent) or
 * `GameRetry` (transient); return to accept. Runs after the foundation checks
 * (schema, capability, clock, chain, presence, rate limits, budgets).
 */
export type PlausibilityHook = (
	ctx: PlausibilityCtx,
	payload: unknown
) => Promise<void> | void;

const plausibilityHooks = new Map<string, PlausibilityHook[]>();

export function registerPlausibilityHook(
	type: string,
	hook: PlausibilityHook
): void {
	if (type !== "*" && !catalogue.events.has(type)) {
		throw new RegistryError(`registerPlausibilityHook(${type}): unknown type`);
	}
	const list = plausibilityHooks.get(type) ?? [];
	list.push(hook);
	plausibilityHooks.set(type, list);
}

export const plausibilityHooksFor = (type: string): PlausibilityHook[] => [
	...(plausibilityHooks.get("*") ?? []),
	...(plausibilityHooks.get(type) ?? []),
];
