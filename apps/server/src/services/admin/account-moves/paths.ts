// Where the database holds a SteamID64 of a player, worked out from the
// registered Mongoose schemas so a new model is covered without a change here
// (like ../../core/account-data/policy.ts does for user ids).
//
// A move (#246) keeps the player's user id, so rows keyed by user id need
// nothing. Rows that also name the SteamID64 are given the new one:
// - live paths, which the site and the game servers look players up by, in the
//   transaction that switches the accounts (./switch.ts);
// - every path once more, history included, in the sweep after it (./sweep.ts).
//
// Not seen by this walk, so not rewritten: Map and Mixed fields, and SteamIDs
// written inside text or links.
import { mongoose } from "@hype/db";
import type { Model, Schema, SchemaType } from "mongoose";

import { PAYMENT_COLLECTIONS } from "../../core/account-data/policy";

/** The switch handles these by hand (./switch.ts). */
export const SWITCHED_COLLECTIONS = new Set<string>([
	"account",
	"device_sessions",
	"game_motd_tokens",
	"game_player_revs",
	"profiles",
	"session",
	"user",
	"verification",
]);

/** Payment collections whose SteamID64 is looked up later, so it must follow. */
const PAYMENTS_THAT_FOLLOW = new Set(["startup_orders", "tradebot_donations"]);

/** Records that keep the SteamID64 they were written with. */
export const KEPT_COLLECTIONS = new Set<string>([
	// Payments as they were made: what the provider and the trade bot know.
	...PAYMENT_COLLECTIONS.filter((name) => !PAYMENTS_THAT_FOLLOW.has(name)),
	"account_deletions",
	// Names both accounts on purpose.
	"account_moves",
	// Staff logs, append-only.
	"rcon_commands",
	"server_logs",
	"server_messages",
	// About one Steam account, not about the player: its bans, its backpack,
	// what the anti-cheat saw it do.
	"anticheat_detections",
	"steam_ban_checks",
	"tf2_backpack_snapshots",
]);

/**
 * Histories with many rows per player that nothing looks the player up by at
 * the moment of the move: left to the sweep so the transaction stays small.
 */
export const HISTORY_COLLECTIONS = new Set<string>([
	"chat_messages",
	"chat_player_lines",
	"game_events",
	"game_presences",
	"heartbeat_players",
	"legends_ledger",
	"map_player_days",
	"partner_xp_reports",
	"server_connects",
	"server_disconnects",
]);

const STEAM_FIELD = /^steamId$|SteamId$/;
const STEAM_LIST = /SteamIds$/;
/** Lists of SteamIDs whose name does not say so ("collection:field"). */
const OTHER_STEAM_LISTS = new Set([
	"game_mission_runs:winners",
	"game_side_quest_runs:contributors",
	"game_supply_rolls:claims",
]);
/** Say who was already paid, so they follow at once: no second claim. */
const PAID_ONCE = new Set(["game_supply_rolls:claims"]);
/** Our own bots, never a player. */
const NOT_A_PLAYER = new Set(["botSteamId"]);
/** Top-level paths that hold the user id a row belongs to. */
const OWNER_FIELDS = ["userId", "authorId", "ownerId"] as const;

interface Segment {
	/** True for a list: of subdocuments, or of SteamIDs when it is the last one. */
	list: boolean;
	name: string;
}

export interface SteamPath {
	collection: string;
	/** Rewritten in the transaction of the switch. */
	live: boolean;
	model: Model<unknown>;
	/** The row's own user id field, when it has one. */
	ownerPath: string | null;
	/** As a filter writes it: "participants.steamId". */
	path: string;
	segments: Segment[];
}

type Nested = SchemaType & { schema?: Schema };

/** Every SteamID64 path of one schema, those in subdocuments included. */
export function steamSegments(schema: Schema, collection = ""): Segment[][] {
	const out: Segment[][] = [];
	const walk = (at: Schema, before: Segment[]) => {
		at.eachPath((name, type) => {
			// A Map ("campaigns.$*") has no fixed path to search or update.
			if (type.instance === "Map" || name.includes("$*")) {
				return;
			}
			const list = type.instance === "Array";
			const here = [...before, { list, name }];
			const sub = (type as Nested).schema;
			const leaf = name.split(".").at(-1) ?? name;
			if (sub) {
				walk(sub, here);
			} else if (
				list
					? STEAM_LIST.test(leaf) ||
						OTHER_STEAM_LISTS.has(`${collection}:${name}`)
					: isSteamField(leaf, type)
			) {
				out.push(here);
			}
		});
	};
	walk(schema, []);
	return out;
}

const isSteamField = (leaf: string, type: SchemaType) =>
	type.instance === "String" &&
	STEAM_FIELD.test(leaf) &&
	!NOT_A_PLAYER.has(leaf);

/** Paths that lead an index or are part of a unique one. */
function lookupPaths(schema: Schema): Set<string> {
	const out = new Set<string>();
	for (const [keys, options] of schema.indexes()) {
		const names = Object.keys(keys);
		const unique = (options as { unique?: unknown } | undefined)?.unique;
		for (const name of unique ? names : names.slice(0, 1)) {
			out.add(name);
		}
	}
	return out;
}

function pathsOf(model: Model<unknown>): SteamPath[] {
	const collection = model.collection.collectionName;
	const lookups = lookupPaths(model.schema);
	const ownerPath =
		OWNER_FIELDS.find(
			(name) => model.schema.path(name)?.instance === "ObjectId"
		) ?? null;
	return steamSegments(model.schema, collection).map((segments) => {
		const path = segments.map((s) => s.name).join(".");
		return {
			collection,
			live:
				PAID_ONCE.has(`${collection}:${path}`) ||
				(lookups.has(path) && !HISTORY_COLLECTIONS.has(collection)),
			model,
			ownerPath: path === "steamId" ? ownerPath : null,
			path,
			segments,
		};
	});
}

let cached: SteamPath[] | null = null;

/** Every path a move rewrites, built once (the registry is fixed after boot). */
export function steamPaths(): SteamPath[] {
	if (cached) {
		return cached;
	}
	const byKey = new Map<string, SteamPath>();
	for (const name of mongoose.modelNames()) {
		const model = mongoose.model(name) as Model<unknown>;
		const { collectionName } = model.collection;
		if (
			SWITCHED_COLLECTIONS.has(collectionName) ||
			KEPT_COLLECTIONS.has(collectionName)
		) {
			continue;
		}
		for (const found of pathsOf(model)) {
			const key = pathKey(found);
			// Two models of one collection (a kind of trade post): live wins.
			if (!byKey.get(key)?.live) {
				byKey.set(key, found);
			}
		}
	}
	cached = [...byKey.values()].sort((a, b) =>
		pathKey(a).localeCompare(pathKey(b))
	);
	return cached;
}

export const pathKey = (at: Pick<SteamPath, "collection" | "path">) =>
	`${at.collection}:${at.path}`;

export interface SteamUpdate {
	arrayFilters: Record<string, string>[];
	filter: Record<string, unknown>;
	update: { $set: Record<string, string> };
}

/**
 * The update that gives rows naming `from` the SteamID64 `to`. In a list only
 * the entries that name `from` change: other players are in it too. Running it
 * again finds nothing, which is what makes the sweep safe to repeat.
 */
export function steamUpdate(
	at: Pick<SteamPath, "path" | "segments">,
	from: string,
	to: string
): SteamUpdate {
	const arrayFilters: Record<string, string>[] = [];
	const target = at.segments.map((segment, i) => {
		if (!segment.list) {
			return segment.name;
		}
		const id = `h${arrayFilters.length}`;
		const rest = at.segments.slice(i + 1).map((s) => s.name);
		arrayFilters.push({ [[id, ...rest].join(".")]: from });
		return `${segment.name}.$[${id}]`;
	});
	return {
		arrayFilters,
		filter: { [at.path]: from },
		update: { $set: { [target.join(".")]: to } },
	};
}
