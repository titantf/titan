// Cheat codes (legacy table `cheatcode` and the never-dispatched
// titan/item/type/misc/cheatcode.sp): `store.use` kind `cheatCode`, the
// player section `cheats` and the server section `cheats`.
//
// A personal code changes only what its user sees or hears; using it again
// while active extends it (up to CHEAT_PERSONAL_CAP_SECONDS from now). A
// shared code gives every player on the server the same effect: one at a
// time per server, then a CHEAT_SHARED_COOLDOWN_SECONDS pause. The server
// decides and records; titan-cheats only shows and applies.
import { CheatCodeLockModel, CheatCodeModel } from "@hype/db";
import type {
	CheatCodeDef,
	CheatCodeUse,
	CheatsSection,
	CheatsServerSection,
} from "@hype/game-contract";
import {
	CHEAT_CODE_ITEM_TYPE,
	CHEAT_CODES,
	CHEAT_PERSONAL_CAP_SECONDS,
	CHEAT_SHARED_COOLDOWN_SECONDS,
	cheatCodeOf,
} from "@hype/game-contract";

import type { EventCtx, SectionLoadCtx } from "../core/registry";
import type { GameServerCtx, ObjectId } from "../core/types";
import type { StoreItemDoc } from "./items";
import { ownerOf } from "./items";

const MS = 1000;
const unix = (d: Date) => Math.floor(d.getTime() / MS);

/** Server tags on which shared codes are always refused (game modes with their own rules). */
const SHARED_BLOCKED_TAGS = ["mvm", "dodgeball"] as const;

interface CheatRow {
	_id: ObjectId;
	expiresAt: Date;
	key: string;
	name?: string | null;
	steamId: string;
}

/** True when the server's tags say shared cheat codes are not allowed there. */
export const sharedBlockedByTags = (tags: readonly string[]): boolean =>
	tags.some((t) =>
		SHARED_BLOCKED_TAGS.some((blocked) => t.toLowerCase().includes(blocked))
	);

/**
 * Serialise activations of one server or player: the first write of the
 * transaction hits the same row, so a concurrent activation hits a
 * WriteConflict, is retried and then sees this one's code.
 */
async function lock(ctx: EventCtx, key: string): Promise<void> {
	await CheatCodeLockModel.updateOne(
		{ key },
		{ $inc: { n: 1 } },
		{ session: ctx.session, upsert: true }
	);
}

/** The catalogue row of a cheat code item (NOT_USABLE for an unknown key or a wrong type). */
export function cheatDefOf(ctx: EventCtx, item: StoreItemDoc): CheatCodeDef {
	const def = cheatCodeOf(item.function ?? "");
	if (!def || item.type !== CHEAT_CODE_ITEM_TYPE) {
		return ctx.reject(
			"NOT_USABLE",
			"This item is not meant to be used here. The item was not consumed."
		);
	}
	return def;
}

const toUse = (
	def: CheatCodeDef,
	expiresAt: Date,
	extended: boolean
): CheatCodeUse => ({
	expiresAt: unix(expiresAt),
	extended,
	key: def.key,
	kind: def.kind,
	name: def.name,
	word: def.word,
});

async function startShared(
	ctx: EventCtx,
	def: CheatCodeDef,
	sharedAllowed: boolean
): Promise<CheatCodeUse> {
	const owner = ownerOf(ctx);
	if (!sharedAllowed || sharedBlockedByTags(ctx.server.tags)) {
		ctx.reject(
			"SHARED_DISABLED",
			"Shared cheat codes are switched off on this server. The item was not consumed."
		);
	}
	const serverId = ctx.server._id;
	await lock(ctx, `server:${String(serverId)}`);
	const now = ctx.receivedAt;
	const last = await CheatCodeModel.findOne(
		{ kind: "shared", serverId },
		{ expiresAt: 1 },
		{ session: ctx.session }
	)
		.sort({ expiresAt: -1 })
		.lean<Pick<CheatRow, "_id" | "expiresAt">>();
	if (last && last.expiresAt.getTime() > now.getTime()) {
		ctx.reject(
			"SHARED_ACTIVE",
			"A shared cheat code is already running on this server. The item was not consumed."
		);
	}
	if (last) {
		const until = last.expiresAt.getTime() + CHEAT_SHARED_COOLDOWN_SECONDS * MS;
		if (until > now.getTime()) {
			const left = Math.ceil((until - now.getTime()) / MS);
			ctx.reject(
				"SHARED_COOLDOWN",
				`Another shared cheat code can be used on this server in ${left} seconds. The item was not consumed.`
			);
		}
	}
	const expiresAt = new Date(now.getTime() + def.seconds * MS);
	await CheatCodeModel.create(
		[
			{
				eventId: ctx.eventId,
				expiresAt,
				key: def.key,
				kind: "shared",
				name: ctx.profile?.name ?? "",
				seconds: def.seconds,
				serverId,
				startedAt: now,
				steamId: owner.steamId,
				userId: owner.userId,
			},
		],
		{ session: ctx.session }
	);
	return toUse(def, expiresAt, false);
}

async function startPersonal(
	ctx: EventCtx,
	def: CheatCodeDef
): Promise<CheatCodeUse> {
	const owner = ownerOf(ctx);
	await lock(ctx, `user:${String(owner.userId)}`);
	const now = ctx.receivedAt;
	const cap = now.getTime() + CHEAT_PERSONAL_CAP_SECONDS * MS;
	const active = await CheatCodeModel.findOne(
		{
			expiresAt: { $gt: now },
			key: def.key,
			kind: "personal",
			userId: owner.userId,
		},
		{ expiresAt: 1 },
		{ session: ctx.session }
	)
		.sort({ expiresAt: -1 })
		.lean<Pick<CheatRow, "_id" | "expiresAt">>();
	if (active) {
		const from = active.expiresAt.getTime();
		const to = Math.min(from + def.seconds * MS, cap);
		const added = Math.floor((to - from) / MS);
		if (added < 1) {
			ctx.reject(
				"CHEAT_CAPPED",
				`${def.name} is already active for the longest time allowed (${CHEAT_PERSONAL_CAP_SECONDS / 60} minutes). The item was not consumed.`
			);
		}
		const expiresAt = new Date(from + added * MS);
		await CheatCodeModel.updateOne(
			{ _id: active._id },
			{ $inc: { seconds: added }, $set: { expiresAt } },
			{ session: ctx.session }
		);
		return toUse(def, expiresAt, true);
	}
	const expiresAt = new Date(Math.min(now.getTime() + def.seconds * MS, cap));
	await CheatCodeModel.create(
		[
			{
				eventId: ctx.eventId,
				expiresAt,
				key: def.key,
				kind: "personal",
				name: ctx.profile?.name ?? "",
				seconds: def.seconds,
				serverId: ctx.server._id,
				startedAt: now,
				steamId: owner.steamId,
				userId: owner.userId,
			},
		],
		{ session: ctx.session }
	);
	return toUse(def, expiresAt, false);
}

/**
 * Switch on the code of `def` for the acting player (personal) or the server
 * (shared). Rejections happen before anything is written; the caller
 * consumes the unit afterwards in the same transaction.
 */
export async function activateCheatCode(
	ctx: EventCtx,
	def: CheatCodeDef,
	sharedAllowed: boolean
): Promise<CheatCodeUse> {
	const owner = ownerOf(ctx);
	const cheat =
		def.kind === "shared"
			? await startShared(ctx, def, sharedAllowed)
			: await startPersonal(ctx, def);
	ctx.touch(owner.steamId, "cheats");
	ctx.audit({ cheat: def.key, cheatExpiresAt: cheat.expiresAt });
	return cheat;
}

/** Player-facing line of the `store.use` result. */
export function cheatMessage(cheat: CheatCodeUse): string {
	if (cheat.extended) {
		return `${cheat.name} was extended.`;
	}
	return cheat.kind === "shared"
		? `${cheat.name} is on for everyone on this server.`
		: `${cheat.name} is on for you.`;
}

/* --------------------------------- sections -------------------------------- */

/** Player section `cheats`: active personal codes, one per key, sorted by key. */
export async function cheatsSection({
	userId,
}: Pick<SectionLoadCtx, "userId">): Promise<CheatsSection> {
	if (!userId) {
		return { items: [] };
	}
	const rows = await CheatCodeModel.find(
		{ expiresAt: { $gt: new Date() }, kind: "personal", userId },
		{ expiresAt: 1, key: 1 }
	)
		.sort({ expiresAt: -1 })
		.limit(CHEAT_CODES.length * 4)
		.lean<Pick<CheatRow, "_id" | "expiresAt" | "key">[]>();
	const byKey = new Map<string, number>();
	for (const r of rows) {
		const at = unix(r.expiresAt);
		if ((byKey.get(r.key) ?? 0) < at) {
			byKey.set(r.key, at);
		}
	}
	return {
		items: [...byKey]
			.sort(([a], [b]) => a.localeCompare(b))
			.slice(0, CHEAT_CODES.length)
			.map(([key, expiresAt]) => ({ expiresAt, key })),
	};
}

/** Server section `cheats`: the running shared code and the cooldown end. */
export async function cheatsServerSection({
	server,
}: {
	server: Pick<GameServerCtx, "_id">;
}): Promise<CheatsServerSection> {
	const none = { expiresAt: 0, key: "", name: "", steamId: "" };
	const last = await CheatCodeModel.findOne(
		{ kind: "shared", serverId: server._id },
		{ expiresAt: 1, key: 1, name: 1, steamId: 1 }
	)
		.sort({ expiresAt: -1 })
		.lean<CheatRow>();
	if (!last) {
		return { cooldownUntil: 0, shared: none };
	}
	const active = last.expiresAt.getTime() > Date.now();
	return {
		cooldownUntil: unix(last.expiresAt) + CHEAT_SHARED_COOLDOWN_SECONDS,
		shared: active
			? {
					expiresAt: unix(last.expiresAt),
					key: last.key,
					name: last.name ?? "",
					steamId: last.steamId,
				}
			: none,
	};
}
