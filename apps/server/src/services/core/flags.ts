// Feature flags: the registry (`@hype/contracts/flag-registry`) lists every
// known flag with its default; admins override one with `setFlag`, stored in
// `feature_flags`. Reads go through an in-process cache (`FLAGS_CACHE_MS`),
// cleared by `setFlag`; other instances catch up within the TTL.
//
// A flag marked `needsServer` in the registry also needs its setup on this
// server (`SERVER_READY`): the public read and `requireFlag` answer false
// until it is there, whatever the switch says. `isFlagSwitchedOn` reads the
// switch alone, for routes that tell "switched off" from "not set up".
//
// This file holds no permission check: the admin routes that call `setFlag`
// and `listFlags` own the role guard and the staff audit entry.
import { DomainError } from "@hype/contracts/errors";
import {
	type AdminFeatureFlag,
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	type FeatureFlagKey,
	type FeatureFlags,
	isFeatureFlagKey,
} from "@hype/contracts/flag-registry";
import { FeatureFlagModel, mongoose } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { serverHudBase } from "../tf2/hud/base";

/** Flags gate routes on every request: a short TTL keeps those reads cheap. */
export const FLAGS_CACHE_MS = 5000;

interface FlagDoc {
	enabled: boolean;
	key: string;
	updatedAt?: Date | null;
	updatedBy?: mongoose.Types.ObjectId | null;
}

/** The registry keys marked `needsServer`. */
type ServerFlagKey = {
	[K in FeatureFlagKey]: (typeof FEATURE_FLAGS)[K] extends { needsServer: true }
		? K
		: never;
}[FeatureFlagKey];

/** Whether this server has what each `needsServer` flag needs. */
const SERVER_READY: Record<ServerFlagKey, () => boolean> = {
	hudBuilder: () => serverHudBase.ready(),
};

interface FlagReads {
	/** What clients and `requireFlag` see: the switch and the server's setup. */
	flags: FeatureFlags;
	/** The switches alone: stored overrides over the registry defaults. */
	switches: FeatureFlags;
}

let flagsCache: { at: number; value: Promise<FlagReads> } | null = null;

async function loadFlags(): Promise<FlagReads> {
	const docs = await FeatureFlagModel.find(
		{ key: { $in: FEATURE_FLAG_KEYS } },
		{ enabled: 1, key: 1 }
	).lean<FlagDoc[]>();
	const switches = defaultFeatureFlags();
	for (const doc of docs) {
		if (isFeatureFlagKey(doc.key)) {
			switches[doc.key] = doc.enabled;
		}
	}
	const flags = { ...switches };
	for (const [key, ready] of Object.entries(SERVER_READY) as [
		ServerFlagKey,
		() => boolean,
	][]) {
		flags[key] = switches[key] && ready();
	}
	return { flags, switches };
}

function readFlags(now: number): Promise<FlagReads> {
	if (flagsCache && now - flagsCache.at < FLAGS_CACHE_MS) {
		return flagsCache.value;
	}
	const value = loadFlags();
	flagsCache = { at: now, value };
	value.catch(() => {
		flagsCache = null;
	});
	return value;
}

const flagsOf = new WeakMap<Promise<FlagReads>, Promise<FeatureFlags>>();

/**
 * Every registered flag (`{ [key]: boolean }`), stored overrides over the
 * registry defaults and off while the server lacks what the flag needs,
 * cached for `FLAGS_CACHE_MS`.
 */
export function getFlags(now = Date.now()): Promise<FeatureFlags> {
	const reads = readFlags(now);
	let flags = flagsOf.get(reads);
	if (!flags) {
		flags = reads.then((read) => read.flags);
		flagsOf.set(reads, flags);
	}
	return flags;
}

/**
 * Whether an admin left one flag switched on, whether or not the server has
 * what the flag needs (cached read).
 */
export async function isFlagSwitchedOn(
	key: FeatureFlagKey,
	now = Date.now()
): Promise<boolean> {
	return (await readFlags(now)).switches[key];
}

/** Whether one registered flag is on (cached read). */
export async function isFlagEnabled(
	key: FeatureFlagKey,
	now = Date.now()
): Promise<boolean> {
	return (await getFlags(now))[key];
}

/**
 * Whether one registered flag is on, read from the database past the cache:
 * for a value another process keeps (a game snapshot section refetched right
 * after a switch), where a 5 s old answer would stay until the next refetch.
 */
export async function isFlagEnabledFresh(
	key: FeatureFlagKey
): Promise<boolean> {
	return (await loadFlags()).flags[key];
}

type FlagSwitchListener = (
	key: FeatureFlagKey,
	enabled: boolean
) => Promise<void> | void;

const switchListeners: FlagSwitchListener[] = [];

/**
 * Run `listener` after every `setFlag` (the game API refetches what a flag
 * hides in game). A listener logs its own failures; one that throws never
 * fails the switch.
 */
export function onFlagSwitch(listener: FlagSwitchListener): void {
	switchListeners.push(listener);
}

export function clearFlagsCache(): void {
	flagsCache = null;
}

function unknownFlag(key: string): DomainError {
	return new DomainError(404, "FLAG_NOT_FOUND", `Unknown feature flag ${key}`);
}

function toAdminFlag(
	key: FeatureFlagKey,
	doc: FlagDoc | null | undefined
): AdminFeatureFlag {
	const def = FEATURE_FLAGS[key];
	return {
		default: def.default,
		description: def.description,
		enabled: doc ? doc.enabled : def.default,
		key,
		updatedAt: doc?.updatedAt ? doc.updatedAt.toISOString() : null,
		updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
	};
}

/** Every registered flag with its description, default and last switch (uncached). */
export async function listFlags(): Promise<AdminFeatureFlag[]> {
	const docs = await FeatureFlagModel.find({
		key: { $in: FEATURE_FLAG_KEYS },
	}).lean<FlagDoc[]>();
	const byKey = new Map(docs.map((d) => [d.key, d]));
	return FEATURE_FLAG_KEYS.map((key) => toAdminFlag(key, byKey.get(key)));
}

/**
 * Switch a registered flag on or off and record who did it and when.
 * Unknown keys are refused (`404 FLAG_NOT_FOUND`). Clears the read cache.
 */
export async function setFlag(
	key: string,
	enabled: boolean,
	actorId: string | mongoose.Types.ObjectId
): Promise<AdminFeatureFlag> {
	if (!isFeatureFlagKey(key)) {
		throw unknownFlag(key);
	}
	if (typeof enabled !== "boolean") {
		throw new DomainError(400, "VALIDATION_ERROR", "enabled must be a boolean");
	}
	if (!isObjectIdString(String(actorId))) {
		throw new DomainError(400, "VALIDATION_ERROR", "Invalid actor id");
	}
	const updatedBy = new mongoose.Types.ObjectId(String(actorId));
	const doc = await FeatureFlagModel.findOneAndUpdate(
		{ key },
		{ $set: { enabled, updatedAt: new Date(), updatedBy } },
		{ returnDocument: "after", upsert: true }
	).lean<FlagDoc>();
	clearFlagsCache();
	await Promise.allSettled(
		switchListeners.map(async (listener) => listener(key, enabled))
	);
	return toAdminFlag(key, doc);
}
