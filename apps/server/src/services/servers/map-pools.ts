// Map pools: named rotations staff edit in the admin panel, assigned to game
// servers, which read their own one from the Game API (./map-pools/game-read).
// Every save is a new revision with a stored version, so it can be undone.
// Missions and the map library: ./map-pools/catalog.
import { heldMap } from "@hype/contracts/held-maps";
import {
	type MapPool,
	type MapPoolList,
	type MapPoolSummary,
	type MapPoolVersion,
	POOL_VERSIONS_KEPT,
	type PoolMap,
	poolMapsProblem,
} from "@hype/contracts/staff-map-pools";
import {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MapPoolVersionModel,
	type mongoose,
	ServerTemplateModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, DomainError, HttpError, notFound } from "../../lib/errors";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "./format";
import { liveHostnames } from "./live-names";
import { POOL_MISSIONS, withKnownMissions } from "./map-pools/catalog";
import { describePoolChange } from "./map-pools/changes";
import { missionsNow } from "./map-pools/renames";
import { templatesByServer } from "./templates/lookup";
import { poolOf } from "./templates/resolve";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** What staff edit; the rest of a pool is bookkeeping. */
export interface PoolContent {
	description: string;
	maps: PoolMap[];
	name: string;
}

export interface PoolDoc extends PoolContent {
	_id: Id;
	revision: number;
	updatedAt: Date;
}

export const POOL_NAME_TAKEN = {
	code: "POOL_NAME_TAKEN",
	description: "Another pool has this name (case is ignored)",
	status: 409,
};
export const POOL_CHANGED = {
	code: "POOL_CHANGED",
	description: "Somebody saved this pool after `revision` was read",
	status: 409,
};
export const POOL_IN_USE = {
	code: "POOL_IN_USE",
	description: "A server still plays this pool",
	status: 409,
};

const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;
const poolGone = () => notFound("Map pool not found");

const toSummary = (
	doc: Omit<PoolDoc, "maps">,
	mapCount: number,
	serverIds: string[]
): MapPoolSummary => ({
	description: doc.description,
	id: String(doc._id),
	mapCount,
	name: doc.name,
	revision: doc.revision,
	serverIds,
	updatedAt: iso(doc.updatedAt),
});

async function toPool(doc: PoolDoc): Promise<MapPool> {
	const links = await MapPoolServerModel.find({ poolId: doc._id })
		.select("serverId")
		.lean();
	return {
		...toSummary(
			doc,
			doc.maps.length,
			links.map((link) => String(link.serverId))
		),
		maps: doc.maps.map(({ group, map, offMissions }) => ({
			group: group ?? "",
			map,
			offMissions: missionsNow(offMissions),
		})),
	};
}

export async function listPools(): Promise<MapPoolList> {
	const [pools, links, servers, names, templates] = await Promise.all([
		MapPoolModel.aggregate<Omit<PoolDoc, "maps"> & { mapCount: number }>([
			{ $addFields: { mapCount: { $size: "$maps" } } },
			{ $project: { maps: 0 } },
			{ $sort: { name: 1 } },
		]).collation({ locale: "en", strength: 2 }),
		MapPoolServerModel.find().lean(),
		GameServerModel.find().select(`${STAFF_PLACE_FIELDS} enabled`).lean(),
		liveHostnames(),
		templatesByServer(),
	]);
	const known = new Set(servers.map((server) => String(server._id)));
	const linkOf = new Map(links.map((link) => [String(link.serverId), link]));
	return {
		items: pools.map((pool) =>
			toSummary(
				pool,
				pool.mapCount,
				links
					.filter((link) => String(link.poolId) === String(pool._id))
					.map((link) => String(link.serverId))
					.filter((id) => known.has(id))
			)
		),
		servers: servers
			.map((server) => {
				const link = linkOf.get(String(server._id));
				const poolId = link?.poolId ? String(link.poolId) : null;
				const template = templates.get(String(server._id));
				const plays = poolOf(link?.poolId, template);
				// A read of the pool it had before says nothing about the new one.
				const current =
					String(link?.readPoolId ?? null) === String(plays ?? null);
				return {
					...staffPlace(server, names.get(String(server._id))),
					enabled: server.enabled !== false,
					id: String(server._id),
					poolId,
					readAt: iso(link?.readAt),
					readRevision: current ? (link?.readRevision ?? null) : null,
					template: template
						? {
								id: String(template._id),
								name: template.name,
								poolId: template.poolId ? String(template.poolId) : null,
							}
						: null,
				};
			})
			.sort(byPlace),
	};
}

export async function getPool(id: string): Promise<MapPool> {
	const doc = await MapPoolModel.findById(id).lean<PoolDoc>();
	if (!doc) {
		throw poolGone();
	}
	return toPool(doc);
}

/** The maps as stored, or 400 in words staff can act on. */
function checkedMaps(maps: readonly PoolMap[]): PoolMap[] {
	const clean = withKnownMissions(maps);
	const problem = poolMapsProblem(clean, POOL_MISSIONS);
	if (problem) {
		throw badRequest(problem);
	}
	return clean;
}

async function nameTakenAs409<T>(name: string, save: () => Promise<T>) {
	try {
		return await save();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(
				409,
				POOL_NAME_TAKEN.code,
				`There is already a pool named ${name}`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

/** Store the saved state as a version and drop the oldest ones over the limit. */
async function keepVersion(doc: PoolDoc, change: string, session: Session) {
	await MapPoolVersionModel.create(
		[
			{
				change: change.slice(0, 500),
				description: doc.description,
				maps: doc.maps,
				name: doc.name,
				poolId: doc._id,
				revision: doc.revision,
			},
		],
		{ session }
	);
	await MapPoolVersionModel.deleteMany(
		{ poolId: doc._id, revision: { $lte: doc.revision - POOL_VERSIONS_KEPT } },
		{ session }
	);
}

/** Runs in the transaction of a save: the staff log row belongs to it. */
export type LogSave = (text: string, session: Session) => Promise<unknown>;

export function createPool(input: PoolContent, log: LogSave): Promise<MapPool> {
	const maps = checkedMaps(input.maps);
	return nameTakenAs409(input.name, async () => {
		const doc = await withTransaction(async (session) => {
			const [created] = await MapPoolModel.create([{ ...input, maps }], {
				session,
			});
			const saved = (
				created as NonNullable<typeof created>
			).toObject<PoolDoc>();
			await keepVersion(saved, "created the pool", session);
			await log(
				`created map pool ${saved.name} with ${maps.length} map(s) (${saved._id})`,
				session
			);
			return saved;
		});
		return toPool(doc);
	});
}

/**
 * Save `next` over revision `revision`. A pool somebody else saved in between
 * answers 409, so no edit is lost without a word. `undoOf` is the version a
 * restore goes back to.
 */
export function savePool(
	id: string,
	revision: number,
	next: Partial<PoolContent>,
	log: LogSave,
	undoOf?: number
): Promise<MapPool> {
	const maps = next.maps ? checkedMaps(next.maps) : undefined;
	return nameTakenAs409(next.name ?? "", async () => {
		const doc = await withTransaction(async (session) => {
			const before = await MapPoolModel.findById(id)
				.session(session)
				.lean<PoolDoc>();
			if (!before) {
				throw poolGone();
			}
			if (before.revision !== revision) {
				throw new HttpError(
					409,
					POOL_CHANGED.code,
					"Somebody else saved this pool. Reload it and make your change again."
				);
			}
			const content: PoolContent = {
				description: next.description ?? before.description,
				maps: maps ?? before.maps,
				name: next.name ?? before.name,
			};
			const change = describePoolChange(before, content);
			if (!change) {
				return before;
			}
			const after = await MapPoolModel.findOneAndUpdate(
				{ _id: id, revision },
				{ $inc: { revision: 1 }, $set: content },
				{ returnDocument: "after", session }
			).lean<PoolDoc>();
			if (!after) {
				throw poolGone();
			}
			const text = undoOf
				? `went back to version ${undoOf}: ${change}`
				: change;
			await keepVersion(after, text, session);
			await log(`edited map pool ${before.name} (${id}): ${text}`, session);
			return after;
		});
		return toPool(doc);
	});
}

export async function listVersions(id: string): Promise<MapPoolVersion[]> {
	const rows = await MapPoolVersionModel.aggregate<{
		change: string;
		createdAt: Date;
		mapCount: number;
		revision: number;
	}>([
		{ $match: { poolId: await idOf(id) } },
		{ $sort: { revision: -1 } },
		{ $limit: POOL_VERSIONS_KEPT },
		{
			$project: {
				_id: 0,
				change: 1,
				createdAt: 1,
				mapCount: { $size: "$maps" },
				revision: 1,
			},
		},
	]);
	return rows.map((row) => ({ ...row, createdAt: iso(row.createdAt) }));
}

/** The id of an existing pool, or 404. */
async function idOf(id: string): Promise<Id> {
	const found = await MapPoolModel.exists({ _id: id });
	if (!found) {
		throw poolGone();
	}
	return found._id as Id;
}

/** Make an older version the current one, as a new revision. */
export async function restoreVersion(
	id: string,
	revision: number,
	version: number,
	log: LogSave
): Promise<MapPool> {
	const old = await MapPoolVersionModel.findOne({
		poolId: await idOf(id),
		revision: version,
	}).lean<PoolContent>();
	if (!old) {
		throw notFound("This version is no longer kept");
	}
	const { description, name } = old;
	// A version from before a hold still comes back, without the held map.
	const maps = old.maps.filter((entry) => !heldMap(entry.map));
	return savePool(id, revision, { description, maps, name }, log, version);
}

export function deletePool(id: string, log: LogSave): Promise<void> {
	return withTransaction(async (session) => {
		const used = await MapPoolServerModel.countDocuments({
			poolId: id,
		}).session(session);
		if (used > 0) {
			throw new HttpError(
				409,
				POOL_IN_USE.code,
				"A server still plays this pool. Take it off the server first."
			);
		}
		if (await ServerTemplateModel.exists({ poolId: id }).session(session)) {
			throw new HttpError(
				409,
				POOL_IN_USE.code,
				"A server template uses this pool. Take it off the template first."
			);
		}
		const doc = await MapPoolModel.findByIdAndDelete(id, { session }).lean();
		if (!doc) {
			throw poolGone();
		}
		await MapPoolVersionModel.deleteMany({ poolId: doc._id }, { session });
		await log(
			`deleted map pool ${doc.name} with ${doc.maps.length} map(s) (${id})`,
			session
		);
	});
}

/**
 * The servers that play this pool, as a whole list. A server has one pool, so
 * naming it here takes it off the pool it had; a server left out goes back to
 * its own rotation file. `mayChange` gets the servers that would be put on or
 * taken off the pool and throws to refuse (staff limited to some servers).
 */
export async function setPoolServers(
	id: string,
	serverIds: readonly string[],
	log: LogSave,
	mayChange?: (changed: string[]) => Promise<void>
): Promise<MapPool> {
	const wanted = [...new Set(serverIds)];
	const servers = await GameServerModel.find().select("address").lean();
	const addressOf = new Map(servers.map((s) => [String(s._id), s.address]));
	if (wanted.some((server) => !addressOf.has(server))) {
		throw badRequest("One of these servers is no longer in the registry");
	}
	await withTransaction(async (session) => {
		const pool = await MapPoolModel.findById(id)
			.select("name")
			.session(session)
			.lean();
		if (!pool) {
			throw poolGone();
		}
		const links = await MapPoolServerModel.find({ poolId: pool._id })
			.session(session)
			.lean();
		const had = new Set(links.map((link) => String(link.serverId)));
		const on = wanted.filter((server) => !had.has(server));
		const off = [...had].filter((server) => !wanted.includes(server));
		await mayChange?.([...on, ...off]);
		if (off.length > 0) {
			await MapPoolServerModel.updateMany(
				{ poolId: pool._id, serverId: { $in: off } },
				{ $set: { poolId: null } },
				{ session }
			);
		}
		if (on.length > 0) {
			await MapPoolServerModel.bulkWrite(
				on.map((serverId) => ({
					updateOne: {
						filter: { serverId },
						update: { $set: { poolId: pool._id } },
						upsert: true,
					},
				})),
				{ session }
			);
		}
		const named = (ids: string[]) =>
			ids.map((server) => addressOf.get(server) ?? server).join(", ");
		const changes = [
			on.length > 0 ? `now played on ${named(on)}` : "",
			off.length > 0 ? `no longer played on ${named(off)}` : "",
		].filter(Boolean);
		if (changes.length > 0) {
			await log(
				`map pool ${pool.name} (${id}): ${changes.join("; ")}`,
				session
			);
		}
	});
	return getPool(id);
}
