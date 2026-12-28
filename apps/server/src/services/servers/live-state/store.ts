// Reads and writes of the live documents. Every write is a compare-and-set
// on `version` (the poller and plugin events may write the same server at
// once), and a write that changes what readers see bumps `revision` and goes
// through the publish function.
import { type mongoose, ServerLiveModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { refreshMapLists } from "../../game/challenges-contracts/map-lists";
import { publishServerLiveChange } from "./publish";
import { applyPluginChange } from "./reduce-plugin";
import { emptyLive, trackMap, visibleDigest } from "./state";
import type { LiveState, PluginChange, Stamp } from "./types";

type ObjectId = mongoose.Types.ObjectId;

/** Concurrent writers of one server are few (poller + one plugin): a short retry loop. */
const MAX_ATTEMPTS = 8;

/** A lean document with every field present (defaults are not applied on lean reads). */
function normalize(raw: Partial<LiveState>, serverId: ObjectId): LiveState {
	const base = emptyLive(serverId);
	return {
		...base,
		...raw,
		a2s: { ...base.a2s, ...(raw.a2s ?? {}) },
		left: raw.left ?? [],
		playerList: raw.playerList ?? [],
		plugin: { ...base.plugin, ...(raw.plugin ?? {}) },
		serverId,
		stamps: { ...(raw.stamps ?? {}) },
	};
}

/** Deep copy that keeps the ObjectIds intact. */
function cloneLive(doc: LiveState): LiveState {
	const { _id, serverId, ...rest } = doc;
	return { ...structuredClone(rest), _id, serverId } as LiveState;
}

/** Live documents of the given servers (all when omitted), by server id. */
export async function loadLive(
	serverIds?: ObjectId[]
): Promise<Map<string, LiveState>> {
	const rows = await ServerLiveModel.find(
		serverIds ? { serverId: { $in: serverIds } } : {}
	).lean<Partial<LiveState>[]>();
	const out = new Map<string, LiveState>();
	for (const row of rows) {
		if (row.serverId) {
			out.set(String(row.serverId), normalize(row, row.serverId));
		}
	}
	return out;
}

/**
 * Read, change and write one server's live document (created on first use).
 * `mutate` gets a copy and returns it changed; it may run more than once
 * when another writer got there first, so it must be pure.
 */
export async function updateLive(
	serverId: ObjectId,
	mutate: (doc: LiveState) => LiveState,
	now = new Date()
): Promise<{ doc: LiveState; visible: boolean }> {
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: compare-and-set retry
		const raw = await ServerLiveModel.findOne({ serverId }).lean<
			Partial<LiveState>
		>();
		const base = raw ? normalize(raw, serverId) : emptyLive(serverId);
		const next = trackMap(base, mutate(cloneLive(base)), now);
		const visible = visibleDigest(next) !== visibleDigest(base);
		next.version = base.version + 1;
		if (visible) {
			next.revision = base.revision + 1;
			next.updatedAt = now;
		}
		const { _id, ...fields } = next;
		if (raw) {
			const res = await ServerLiveModel.updateOne(
				{ serverId, version: base.version },
				{ $set: fields }
			);
			if (res.matchedCount !== 1) {
				continue;
			}
			next._id = raw._id;
		} else {
			try {
				const [created] = await ServerLiveModel.insertMany([fields]);
				next._id = created?._id as ObjectId;
			} catch (error) {
				if (isDuplicateKeyError(error)) {
					continue;
				}
				throw error;
			}
		}
		if (visible) {
			publishServerLiveChange({
				online: next.online,
				revision: next.revision,
				serverId: String(serverId),
				updatedAt: now,
			});
		}
		await refreshMapLists(base, next, now);
		return { doc: next, visible };
	}
	throw new Error(`Live state of ${String(serverId)} kept changing`);
}

/** Apply one plugin change (event, snapshot or legacy heartbeat) at `mark`. */
export function applyLiveChange(
	serverId: ObjectId,
	change: PluginChange,
	mark: Stamp,
	now = new Date()
) {
	return updateLive(
		serverId,
		(doc) => applyPluginChange(doc, change, mark, now),
		now
	);
}
