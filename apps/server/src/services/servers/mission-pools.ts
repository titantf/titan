// Mission pools: which Mann vs. Machine missions the game servers play, as
// staff edit them in the admin panel (titantf/titan#1488). Every save is a new
// revision with a stored version, so it can be undone. Where a pool plays:
// ./mission-pools/targets. What a server plays in the end:
// ./mission-pools/final. One mission into pools: ./mission-pools/add.
import {
	MISSION_POOL_VERSIONS_KEPT,
	type MissionPool,
	type MissionPoolContent,
	type MissionPoolEntry,
	type MissionPoolSummary,
	type MissionPoolVersion,
	missionEntriesProblem,
	missionKey,
} from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	MissionPoolModel,
	MissionPoolVersionModel,
	type mongoose,
	ServerTemplateModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, DomainError, HttpError, notFound } from "../../lib/errors";
import { missionNow } from "./map-pools/renames";
import { describeMissionPoolChange } from "./mission-pools/changes";
import {
	allMissionPools,
	allMissions,
	type MissionPoolDoc,
	missionContentOf,
	serversReached,
	serversWithTemplate,
} from "./mission-pools/lookup";
import {
	keepMissionPoolVersion,
	MISSION_POOL_CHANGED,
	MISSION_POOL_IN_USE,
	MISSION_POOL_NAME_TAKEN,
	missionPoolGone,
} from "./mission-pools/shared";
import { iso, type LogSave, type MayChange } from "./templates/shared";

type Session = mongoose.ClientSession;

const toSummary = (doc: MissionPoolDoc): MissionPoolSummary => ({
	description: doc.description,
	entryCount: doc.entries.length,
	forAll: doc.forAll,
	id: String(doc._id),
	name: doc.name,
	onCount: doc.entries.filter((entry) => entry.on).length,
	revision: doc.revision,
	serverIds: doc.serverIds.map(String),
	templateIds: doc.templateIds.map(String),
	updatedAt: iso(doc.updatedAt),
});

const toPool = (doc: MissionPoolDoc): MissionPool => ({
	...toSummary(doc),
	entries: missionContentOf(doc).entries,
});

export const listMissionPools = async (): Promise<MissionPoolSummary[]> =>
	(await allMissionPools()).map(toSummary);

export async function getMissionPool(id: string): Promise<MissionPool> {
	const doc = await MissionPoolModel.findById(id).lean<MissionPoolDoc>();
	if (!doc) {
		throw missionPoolGone();
	}
	return toPool(doc);
}

/**
 * The entries as they are stored, spelled as the mission itself; 400 in words
 * staff can act on. A mission that left the global list (`had`: pulled after
 * tests, say) may stay in a pool that has it: no server plays it, and it is
 * back when the mission is.
 */
async function checkedEntries(
	entries: readonly MissionPoolEntry[],
	had: readonly MissionPoolEntry[],
	session: Session
): Promise<MissionPoolEntry[]> {
	const known = new Map(
		[...had, ...(await allMissions(session))].map((mission) => {
			const name = "name" in mission ? mission.name : mission.mission;
			return [missionKey(name), { map: mission.map, name }];
		})
	);
	const clean = entries.map(({ mission, on, weight }) => {
		const found = known.get(missionKey(missionNow(mission)));
		if (!found) {
			throw badRequest(`There is no mission named ${mission}`);
		}
		return { map: found.map, mission: found.name, on, weight };
	});
	const problem = missionEntriesProblem(clean);
	if (problem) {
		throw badRequest(problem);
	}
	return clean;
}

/** The entries a save stores; a restore brings back what the version had. */
const entriesOfSave = (
	before: MissionPoolContent,
	{ entries }: Partial<MissionPoolContent>,
	restore: boolean,
	session: Session
): Promise<MissionPoolEntry[]> =>
	entries
		? checkedEntries(entries, restore ? entries : before.entries, session)
		: Promise.resolve(before.entries);

async function nameTakenAs409<T>(name: string, save: () => Promise<T>) {
	try {
		return await save();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(
				409,
				MISSION_POOL_NAME_TAKEN.code,
				`There is already a mission pool named ${name}`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

export const createMissionPool = (
	input: MissionPoolContent,
	log: LogSave
): Promise<MissionPool> =>
	nameTakenAs409(input.name, () =>
		withTransaction(async (session) => {
			const entries = await checkedEntries(input.entries, [], session);
			const [created] = await MissionPoolModel.create([{ ...input, entries }], {
				session,
			});
			const saved = (
				created as NonNullable<typeof created>
			).toObject<MissionPoolDoc>();
			await keepMissionPoolVersion(saved, "created the pool", session);
			await log(
				`created mission pool ${saved.name} with ${entries.length} mission(s) (${saved._id})`,
				session
			);
			return toPool(saved);
		})
	);

/**
 * Save `next` over revision `revision`. A pool somebody else saved in between
 * answers 409, so no edit is lost without a word. `mayChange` gets the servers
 * the pool plays on and throws to refuse (staff limited to some servers).
 * `undoOf` is the version a restore goes back to.
 */
export const saveMissionPool = (
	id: string,
	revision: number,
	next: Partial<MissionPoolContent>,
	log: LogSave,
	mayChange?: MayChange,
	undoOf?: number
): Promise<MissionPool> =>
	nameTakenAs409(next.name ?? "", () =>
		withTransaction(async (session) => {
			const doc = await MissionPoolModel.findById(id)
				.session(session)
				.lean<MissionPoolDoc>();
			if (!doc) {
				throw missionPoolGone();
			}
			if (doc.revision !== revision) {
				throw new HttpError(
					409,
					MISSION_POOL_CHANGED.code,
					"Somebody else saved this pool. Reload it and make your change again."
				);
			}
			const before = missionContentOf(doc);
			const content: MissionPoolContent = {
				...before,
				...next,
				entries: await entriesOfSave(before, next, Boolean(undoOf), session),
			};
			const change = describeMissionPoolChange(before, content);
			if (!change) {
				return toPool(doc);
			}
			await mayChange?.(
				serversReached([doc], await serversWithTemplate(session))
			);
			const after = await MissionPoolModel.findOneAndUpdate(
				{ _id: id, revision },
				{ $inc: { revision: 1 }, $set: content },
				{ returnDocument: "after", session }
			).lean<MissionPoolDoc>();
			if (!after) {
				throw missionPoolGone();
			}
			const text = undoOf
				? `went back to version ${undoOf}: ${change}`
				: change;
			await keepMissionPoolVersion(after, text, session);
			await log(
				`edited mission pool ${doc.name} (${id}), at the next map change: ${text}`,
				session
			);
			return toPool(after);
		})
	);

/** The id of an existing pool, or 404. */
async function idOf(id: string): Promise<mongoose.Types.ObjectId> {
	const found = await MissionPoolModel.exists({ _id: id });
	if (!found) {
		throw missionPoolGone();
	}
	return found._id as mongoose.Types.ObjectId;
}

export async function listMissionPoolVersions(
	id: string
): Promise<MissionPoolVersion[]> {
	const rows = await MissionPoolVersionModel.aggregate<{
		change: string;
		createdAt: Date;
		entryCount: number;
		revision: number;
	}>([
		{ $match: { poolId: await idOf(id) } },
		{ $sort: { revision: -1 } },
		{ $limit: MISSION_POOL_VERSIONS_KEPT },
		{
			$project: {
				_id: 0,
				change: 1,
				createdAt: 1,
				entryCount: { $size: "$entries" },
				revision: 1,
			},
		},
	]);
	return rows.map((row) => ({ ...row, createdAt: iso(row.createdAt) }));
}

/** Make an older version the current one, as a new revision. */
export async function restoreMissionPool(
	id: string,
	revision: number,
	version: number,
	log: LogSave,
	mayChange?: MayChange
): Promise<MissionPool> {
	const old = await MissionPoolVersionModel.findOne({
		poolId: await idOf(id),
		revision: version,
	}).lean<MissionPoolContent>();
	if (!old) {
		throw notFound("This version is no longer kept");
	}
	const { description, entries, name } = old;
	return saveMissionPool(
		id,
		revision,
		{ description, entries, name },
		log,
		mayChange,
		version
	);
}

/** Does it play on a place that still exists? */
const stillPlays = async (doc: MissionPoolDoc, session: Session) =>
	doc.forAll ||
	(await ServerTemplateModel.exists({ _id: { $in: doc.templateIds } }).session(
		session
	)) !== null ||
	(await GameServerModel.exists({ _id: { $in: doc.serverIds } }).session(
		session
	)) !== null;

export const deleteMissionPool = (id: string, log: LogSave): Promise<void> =>
	withTransaction(async (session) => {
		const doc = await MissionPoolModel.findById(id)
			.session(session)
			.lean<MissionPoolDoc>();
		if (!doc) {
			throw missionPoolGone();
		}
		if (await stillPlays(doc, session)) {
			throw new HttpError(
				409,
				MISSION_POOL_IN_USE.code,
				"This pool still plays somewhere. Take it off there first."
			);
		}
		await MissionPoolModel.deleteOne({ _id: doc._id }, { session });
		await MissionPoolVersionModel.deleteMany({ poolId: doc._id }, { session });
		await log(
			`deleted mission pool ${doc.name} with ${doc.entries.length} mission(s) (${id})`,
			session
		);
	});
