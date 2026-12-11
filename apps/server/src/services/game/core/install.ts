// Install identity (ARCHITECTURE.md §5.6). Idempotency and the per-player
// chain are keyed by `installId` (a UUID the plugin keeps in its SQLite file),
// not by the GameServer `_id`, so re-registering a server keeps deduplicating
// once an admin re-binds the install; a copied SQLite file (clone) is caught
// by its boot order.
import { DomainError } from "@hype/contracts/errors";
import { GameAlertModel, GameInstallModel } from "@hype/db";
import type { BatchServerInfo } from "@hype/game-contract";

import { isDuplicateKey } from "./errors";
import type { GameServerCtx, InstallCtx } from "./types";

const BOOT_HISTORY = 10;

/**
 * Installs of one server that sent a batch within `INSTALL_ACTIVE_MS`. A new
 * install beyond it is refused (409 INSTALL_LIMIT + alert): rotating
 * installIds would otherwise reset the clock/chain checks and grow
 * GameInstall without bound.
 */
export const MAX_ACTIVE_INSTALLS = 3;
const INSTALL_ACTIVE_MS = 3_600_000;

/** Batch-level refusal → HTTP 409 with this code. */
export class InstallConflict extends DomainError {
	constructor(
		code: "INSTALL_BOUND" | "BOOT_SUPERSEDED" | "INSTALL_LIMIT",
		message: string
	) {
		super(409, code, message);
		this.name = "InstallConflict";
	}
}

async function alertOnce(
	kind: "bootSuperseded" | "installBound" | "installLimit",
	server: GameServerCtx,
	installId: string,
	message: string,
	data: Record<string, unknown>
) {
	await GameAlertModel.updateOne(
		{ installId, kind, resolvedAt: null, serverId: server._id },
		{ $setOnInsert: { data, message } },
		{ upsert: true }
	).catch(() => undefined);
}

/**
 * Resolve (or create) the install for a batch and record the boot:
 * - an install bound to another server → `INSTALL_BOUND` until an admin re-binds it;
 * - a boot id already seen but no longer the latest (A, B, then A again) →
 *   `BOOT_SUPERSEDED` (a cloned SQLite file runs in parallel).
 */
export async function bindInstall(
	server: GameServerCtx,
	info: BatchServerInfo,
	now = new Date()
): Promise<InstallCtx> {
	let doc = await GameInstallModel.findOne({
		installId: info.installId,
	}).lean();
	if (!doc) {
		const active = await GameInstallModel.countDocuments({
			lastBatchAt: { $gte: new Date(now.getTime() - INSTALL_ACTIVE_MS) },
			serverId: server._id,
		});
		if (active >= MAX_ACTIVE_INSTALLS) {
			await alertOnce(
				"installLimit",
				server,
				info.installId,
				"Too many installs of one server token are active",
				{ active }
			);
			throw new InstallConflict(
				"INSTALL_LIMIT",
				"Too many active installs for this server token"
			);
		}
		try {
			const created = await GameInstallModel.create({
				bootHistory: [
					{ bootId: info.bootId, firstSeenAt: now, lastSeenAt: now },
				],
				firstSeenAt: now,
				installId: info.installId,
				lastBatchAt: now,
				lastBootId: info.bootId,
				map: info.map,
				pluginVersion: info.pluginVersion,
				serverId: server._id,
			});
			return {
				bootId: info.bootId,
				firstSeenAt: created.firstSeenAt,
				installId: info.installId,
			};
		} catch (error) {
			if (!isDuplicateKey(error)) {
				throw error;
			}
			doc = await GameInstallModel.findOne({
				installId: info.installId,
			}).lean();
			if (!doc) {
				throw error;
			}
		}
	}
	if (String(doc.serverId) !== String(server._id)) {
		await alertOnce(
			"installBound",
			server,
			info.installId,
			"An install bound to another server sent a batch",
			{ boundTo: String(doc.serverId) }
		);
		throw new InstallConflict(
			"INSTALL_BOUND",
			"This install is bound to another server; an admin must re-bind it"
		);
	}
	const history = doc.bootHistory ?? [];
	const known = history.some((b) => b.bootId === info.bootId);
	if (known && doc.lastBootId !== info.bootId) {
		await GameInstallModel.updateOne(
			{ _id: doc._id },
			{ $set: { supersededAt: now } }
		);
		await alertOnce(
			"bootSuperseded",
			server,
			info.installId,
			"A superseded boot of this install is still sending (cloned SQLite file?)",
			{ bootId: info.bootId, lastBootId: doc.lastBootId }
		);
		throw new InstallConflict(
			"BOOT_SUPERSEDED",
			"A newer boot of this install exists"
		);
	}
	if (known) {
		await GameInstallModel.updateOne(
			{ _id: doc._id, "bootHistory.bootId": info.bootId },
			{
				$set: {
					"bootHistory.$.lastSeenAt": now,
					lastBatchAt: now,
					map: info.map,
					pluginVersion: info.pluginVersion,
				},
			}
		);
	} else {
		// New boot: becomes the latest one. Guarded on the previous latest so two
		// concurrent first batches of different boots cannot both win.
		const res = await GameInstallModel.updateOne(
			{ _id: doc._id, lastBootId: doc.lastBootId },
			{
				$push: {
					bootHistory: {
						$each: [{ bootId: info.bootId, firstSeenAt: now, lastSeenAt: now }],
						$slice: -BOOT_HISTORY,
					},
				},
				$set: {
					lastBatchAt: now,
					lastBootId: info.bootId,
					map: info.map,
					pluginVersion: info.pluginVersion,
				},
			}
		);
		if (res.modifiedCount === 0) {
			// Lost the race against another boot: re-evaluate.
			return bindInstall(server, info, now);
		}
	}
	return {
		bootId: info.bootId,
		firstSeenAt: doc.firstSeenAt ?? now,
		installId: info.installId,
	};
}

/** Raise and return the install's stored seq high-water mark (`seqFloor`). */
export async function raiseSeqFloor(
	installId: string,
	seq: number
): Promise<number> {
	const doc = await GameInstallModel.findOneAndUpdate(
		{ installId },
		{ $max: { maxSeq: seq } },
		{ projection: { maxSeq: 1 }, returnDocument: "after" }
	).lean<{ maxSeq?: number }>();
	return doc?.maxSeq ?? seq;
}

/** `seqFloor` of an install bound to `server` (null when unknown or foreign). */
export async function seqFloorOf(
	server: GameServerCtx,
	installId: string
): Promise<number | null> {
	const doc = await GameInstallModel.findOne(
		{ installId, serverId: server._id },
		{ maxSeq: 1 }
	).lean<{ maxSeq?: number }>();
	return doc ? (doc.maxSeq ?? 0) : null;
}

/** Admin action "transfer install": bind an install to a (re-registered) server. */
export async function rebindInstall(installId: string, serverId: string) {
	const res = await GameInstallModel.updateOne(
		{ installId },
		{ $set: { serverId, supersededAt: null } }
	);
	if (res.matchedCount === 1) {
		await GameAlertModel.updateMany(
			{ installId, resolvedAt: null },
			{ $set: { resolvedAt: new Date() } }
		);
	}
	return res.matchedCount === 1;
}
