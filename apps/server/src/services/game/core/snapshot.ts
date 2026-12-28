// Player snapshot (ARCHITECTURE.md §7.1) and `players:revs` (§7.2). Sections
// come from the registered section providers, each loaded in parallel with a
// 2 s timeout (section-times.ts, which also logs the missing and the slow
// ones); a failing section is `{ error: "UNAVAILABLE" }` and the response then
// carries no ETag. Private sections are only served to servers
// that may read them (`privateReadsAllowed`, never community) while the player
// has an open session on the calling server (or ended < 10 min ago); before
// that they are `{ error: "NOT_PRESENT" }` (no ETag, never cached), so a
// snapshot fetched before `session.start` applied is refetched. A `dev`
// server never serves players outside its dev list: their private sections
// are `{ error: "DEV_SERVER_RESTRICTED" }` (also without a profile), so the
// plugin can tell "not allowed here" from "no answer". A section with a
// `fixedFor` body for the calling server (registry.ts) gets that body instead,
// on every tier and without presence (the casino gate's "no casino on this
// server" on a community server). A full answer also lists the counter
// batches held for the player (held-counters.ts), so their points still show
// after a map change.

import { createHash } from "node:crypto";
import { DomainError } from "@hype/contracts/errors";

import {
	DEV_RESTRICTED_ERROR,
	type FlatValues,
	type SnapshotResponse,
} from "@hype/game-contract";

import { type HeldCounters, heldCountersOf } from "./held-counters";
import { flatValue } from "./hot-values";
import { logGameError } from "./log";
import { findGameProfile } from "./players";
import { presentOnServer, privateReadsAllowed } from "./presence";
import {
	getSnapshotSection,
	type RegisteredSection,
	registeredSnapshotSections,
} from "./registry";
import { getRevs, ZERO_REV } from "./revs";
import { sectionTimes } from "./section-times";
import { steamIdAllowed } from "./trust";
import type { GameServerCtx, ObjectId } from "./types";

/** Flatten a section body into dot paths with string values (`wallet.credits` → "125"). */
export function flatten(
	value: unknown,
	prefix: string,
	out: FlatValues = {},
	depth = 0
): FlatValues {
	if (depth > 8) {
		return out;
	}
	if (value === null || value === undefined) {
		out[prefix] = "";
		return out;
	}
	if (Array.isArray(value)) {
		out[`${prefix}.length`] = String(value.length);
		value.forEach((v, i) => {
			flatten(v, `${prefix}.${i}`, out, depth + 1);
		});
		return out;
	}
	if (typeof value === "object") {
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			flatten(v, `${prefix}.${k}`, out, depth + 1);
		}
		return out;
	}
	if (
		typeof value === "number" ||
		typeof value === "boolean" ||
		typeof value === "string"
	) {
		out[prefix] = flatValue(value);
	}
	return out;
}

function stable(value: unknown): string {
	if (value === undefined) {
		return "null";
	}
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map(stable).join(",")}]`;
	}
	const obj = value as Record<string, unknown>;
	return `{${Object.keys(obj)
		.filter((k) => obj[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
		.join(",")}}`;
}

export const weakEtag = (value: unknown) =>
	`W/"${createHash("sha256").update(stable(value)).digest("base64url")}"`;

/** Unknown section requested → HTTP 400 UNKNOWN_SECTION. */
export class UnknownSection extends DomainError {
	readonly section: string;
	constructor(section: string) {
		super(400, "UNKNOWN_SECTION", `Unknown section ${section}`);
		this.name = "UnknownSection";
		this.section = section;
	}
}

/** Section stub while the player has no session on the calling server. */
export const NOT_PRESENT_ERROR = "NOT_PRESENT";

export interface SnapshotResult {
	body: SnapshotResponse;
	/** Null when a section failed (never cache a partial snapshot). */
	etag: string | null;
}

/** The `fixedFor` bodies the calling server gets instead of loading (registry.ts). */
function fixedBodies(
	providers: readonly RegisteredSection[],
	server: GameServerCtx
): Map<string, unknown> {
	const out = new Map<string, unknown>();
	for (const p of providers) {
		const body = p.fixedFor?.(server);
		if (body !== undefined) {
			out.set(p.name, body);
		}
	}
	return out;
}

/** Only the private stubs of a player this dev server does not serve. */
function restrictedSnapshot(
	providers: readonly RegisteredSection[],
	steamId: string,
	now: Date
): SnapshotResult {
	const names = providers
		.filter((p) => p.visibility === "private")
		.map((p) => p.name);
	return {
		body: {
			flat: {},
			revs: Object.fromEntries(names.map((n) => [n, ZERO_REV])),
			sections: Object.fromEntries(
				names.map((n) => [n, { error: DEV_RESTRICTED_ERROR }])
			),
			serverTime: Math.floor(now.getTime() / 1000),
			steamId,
			userId: null,
		},
		etag: null,
	};
}

/**
 * `null` when the player has no profile yet (never connected), unless this
 * is a dev server that does not serve them (restricted stubs instead).
 */
function resolveProviders(
	requested: readonly string[] | null
): RegisteredSection[] {
	if (!requested?.length) {
		return registeredSnapshotSections();
	}
	return requested.map((name) => {
		const p = getSnapshotSection(name);
		if (!p) {
			throw new UnknownSection(name);
		}
		return p;
	});
}

const isSuspendedBanLookup = (
	server: GameServerCtx,
	canPrivate: boolean,
	restricted: boolean,
	providers: readonly RegisteredSection[]
): boolean =>
	server.suspended &&
	canPrivate &&
	!restricted &&
	providers.length === 1 &&
	providers[0]?.name === "bans";

/** Undefined: not in this answer. Null: the read failed. */
type HeldRead = HeldCounters | null | undefined;

/** Only for an answer with every section, on a server that may read them. */
async function readHeld(
	server: GameServerCtx,
	steamId: string,
	requested: readonly string[] | null,
	now: Date,
	log: (m: string, e?: unknown) => void
): Promise<HeldRead> {
	if (requested?.length || !privateReadsAllowed(server)) {
		return;
	}
	if (!steamIdAllowed(server, steamId)) {
		return;
	}
	try {
		return await heldCountersOf(steamId, now);
	} catch (error) {
		log("[game] held counters of a snapshot failed", error);
		return null;
	}
}

/** The list for a player with a session on the calling server. */
const shownHeld = (
	present: boolean,
	held: HeldRead
): HeldCounters | undefined => (present && held ? held : undefined);

/** Null when the held batches could not be read: never cache that answer. */
function snapshotEtag(
	held: HeldRead,
	revs: Record<string, string>,
	sections: Record<string, unknown>
): string | null {
	if (held === null) {
		return null;
	}
	return weakEtag({ held: held?.length ? held : undefined, revs, sections });
}

export async function buildSnapshot(
	server: GameServerCtx,
	steamId: string,
	requested: readonly string[] | null,
	options: {
		log?: (m: string, e?: unknown) => void;
		now?: Date;
	} = {}
): Promise<SnapshotResult | null> {
	const now = options.now ?? new Date();
	const log = options.log ?? logGameError;
	const providers = resolveProviders(requested);
	const canPrivate = privateReadsAllowed(server);
	const restricted = !steamIdAllowed(server, steamId);
	// While a server token is suspended, session.start is blocked, so newly
	// joining players have no presence row (and first-time visitors have no
	// profile yet). Ban-only lookups still answer so banned players are refused.
	const suspendedBanLookup = isSuspendedBanLookup(
		server,
		canPrivate,
		restricted,
		providers
	);
	// Profile, presence and revs do not depend on each other: one round trip.
	// Revs are still read before any section loads, so a section changed while
	// it loads carries an older rev and is refetched (never stale content under
	// a new rev).
	const [profile, presentIds, revsBySteamId, held] = await Promise.all([
		findGameProfile(steamId),
		canPrivate && !suspendedBanLookup
			? presentOnServer(server._id, [steamId], now)
			: Promise.resolve(new Set<string>()),
		getRevs([steamId]),
		readHeld(server, steamId, requested, now, log),
	]);
	if (!(profile || suspendedBanLookup)) {
		return restricted ? restrictedSnapshot(providers, steamId, now) : null;
	}
	const present = canPrivate && presentIds.has(steamId);
	const fixed = fixedBodies(providers, server);
	const visible = providers.filter(
		(p) =>
			p.visibility === "public" || canPrivate || restricted || fixed.has(p.name)
	);
	const stored = revsBySteamId[steamId] ?? {};
	const ctx = {
		profile,
		server,
		steamId,
		userId: (profile?.userId as ObjectId | undefined) ?? null,
	};
	const times = sectionTimes("snapshot");
	let stubbed = false;
	const loaded = await Promise.all(
		visible.map(async (p) => {
			const own = fixed.has(p.name);
			const allowPrivate = present || own || suspendedBanLookup;
			if (p.visibility === "private" && (restricted || !allowPrivate)) {
				stubbed = true;
				const error = restricted ? DEV_RESTRICTED_ERROR : NOT_PRESENT_ERROR;
				return [p.name, { error }] as const;
			}
			const body = await times.load(p.name, p.schema, () =>
				own ? fixed.get(p.name) : p.load(ctx)
			);
			return [p.name, body] as const;
		})
	);
	times.log();
	const sections = Object.fromEntries(loaded) as Record<string, unknown>;
	const revs: Record<string, string> = {};
	const flat: Record<string, FlatValues> = {};
	for (const [name, body] of loaded) {
		revs[name] = stored[name] ?? ZERO_REV;
		if (!(body && typeof body === "object" && "error" in body)) {
			flat[name] = flatten(body, name);
		}
	}
	const partial = stubbed || times.missing.length > 0 || suspendedBanLookup;
	const etag = partial ? null : snapshotEtag(held, revs, sections);
	return {
		body: {
			flat,
			held: shownHeld(present, held),
			revs,
			sections,
			serverTime: Math.floor(now.getTime() / 1000),
			steamId,
			userId: profile?.userId ? String(profile.userId) : null,
		},
		etag,
	};
}

/**
 * Revs of the requested players that have an open session on the calling
 * server. Every section the server may read is listed (`ZERO_REV` when it
 * never changed), so a section the plugin never received is always fetched.
 */
export async function revsForServer(
	server: GameServerCtx,
	steamIds: readonly string[],
	now = new Date()
): Promise<Record<string, Record<string, string>>> {
	const present = await presentOnServer(server._id, [...steamIds], now, 0);
	const ids = [...present];
	const revs = await getRevs(ids);
	const canPrivate = privateReadsAllowed(server);
	const providers = registeredSnapshotSections();
	const fixed = fixedBodies(providers, server);
	const names = providers
		.filter((p) => p.visibility === "public" || canPrivate || fixed.has(p.name))
		.map((p) => p.name);
	return Object.fromEntries(
		ids.map((id) => {
			const own = revs[id] ?? {};
			const all: Record<string, string> = {};
			for (const name of names) {
				all[name] = own[name] ?? ZERO_REV;
			}
			return [id, all];
		})
	);
}
