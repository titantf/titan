// One mission into mission pools (titantf/titan#1488): the step that lets an
// approved Mission Maker mission (titantf/titan#1490) or an uploaded one play.
// It adds; only an approved version takes the place of the one before it, when
// the maker gave the mission another name. A target without a pool gets one, and
// ./resolve lays a template's or a server's pool on top of what is there, so no
// server is left with only this mission; a new pool for all starts with every
// installed one.
import { createHash } from "node:crypto";
import {
	MISSION_POOL_DESCRIPTION_MAX,
	MISSION_POOL_ENTRIES_MAX,
	type MissionPoolEntry,
	type MissionTarget,
	missionKey,
	missionTargetKey,
	type NewServerMission,
	newMissionProblem,
	type ServerMission,
} from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	MissionPoolModel,
	mongoose,
	ServerMissionModel,
	ServerTemplateModel,
} from "@hype/db";

import { badRequest, HttpError } from "../../../lib/errors";
import { STAFF_PLACE_FIELDS, staffPlace } from "../format";
import { missionNow } from "../map-pools/renames";
import type { LogSave, MayChange } from "../templates/shared";
import {
	allMissionPools,
	allMissions,
	layersOf,
	type MissionPoolDoc,
	poolOfTarget,
	type ServerMissionDoc,
	SHIPPED_MISSIONS,
	serversReached,
	serversWithTemplate,
} from "./lookup";
import { playsMission } from "./resolve";
import { keepMissionPoolVersion, MISSION_NAME_TAKEN } from "./shared";
import { ALL_SERVERS, freeName, insertPool, startPool } from "./start";

type Session = mongoose.ClientSession;

export interface AddMissionInput {
	/** Writes the staff log line, in the same transaction. */
	log: LogSave;
	/** Throws to refuse a change to these servers (staff limited to some). */
	mayChange?: MayChange;
	mission: NewServerMission;
	/**
	 * It takes the place of the earlier versions of this submission, which
	 * play under another name.
	 */
	replaces?: boolean;
	targets: readonly MissionTarget[];
}

export interface AddMissionResult {
	/** Targets whose pool now has it on. */
	added: MissionTarget[];
	/** Targets whose pool had it on before. */
	alreadyThere: MissionTarget[];
	/** The mission is new, or its file is another one than before. */
	newFile: boolean;
	/** Every server that plays it from its next map change. */
	serverIds: string[];
}

/** Names of shipped missions, now and before a rename. */
const SHIPPED_NAMES = new Set(
	SHIPPED_MISSIONS.map((mission) => missionKey(mission.name))
);
const isShipped = (name: string) =>
	SHIPPED_NAMES.has(missionKey(missionNow(name)));

/**
 * Stores the mission, or its new file, and switches it on in the pool of each
 * target. Runs in the caller's transaction: everything is saved, or nothing.
 */
export async function addMissionToPools(
	input: AddMissionInput,
	session: Session
): Promise<AddMissionResult> {
	const { log, mayChange, mission } = input;
	const targets = [
		...new Map(input.targets.map((t) => [missionTargetKey(t), t])).values(),
	];
	const problem =
		targets.length === 0
			? "Pick where the mission plays"
			: newMissionProblem(mission);
	if (problem) {
		throw badRequest(problem);
	}
	const names = await targetNames(targets, session);
	const newFile = await storeMission(mission, session);

	const old = await earlierNames(input, session);
	const before = await allMissionPools(session);
	const current = before.map((pool) => withoutEarlier(pool, old, mission));
	const added: MissionTarget[] = [];
	const alreadyThere: MissionTarget[] = [];
	const changed = new Map(
		current
			.filter((pool) => !before.includes(pool))
			.map((pool) => [String(pool._id), pool])
	);
	const replaced = new Map([...changed.keys()].map((id) => [id, old]));
	const places = new Map<string, string[]>();
	const pools = [...current];
	const made = new Set<string>();
	for (const target of targets) {
		const place = names.get(missionTargetKey(target)) ?? "";
		const pool = poolOfTarget(current, target);
		if (pool && isOn(pool.entries, mission.name)) {
			alreadyThere.push(target);
			continue;
		}
		added.push(target);
		if (!pool) {
			const fresh = newPool(target, place, mission, pools);
			pools.push(fresh);
			made.add(String(fresh._id));
			changed.set(String(fresh._id), fresh);
			places.set(String(fresh._id), [place]);
			continue;
		}
		const id = String(pool._id);
		if (!places.has(id)) {
			const next = {
				...pool,
				entries: withMission(pool.entries, mission),
				revision: pool.revision + Number(!replaced.has(id)),
			};
			changed.set(id, next);
			pools[pools.indexOf(pool)] = next;
		}
		places.set(id, [...(places.get(id) ?? []), place]);
	}

	const known = await allMissions(session);
	const templateOf = await serversWithTemplate(session);
	const serverIds = serversPlaying(known, pools, templateOf, mission);
	await mayChange?.([
		...new Set([
			...serversReached([...changed.values()], templateOf),
			...(newFile ? serverIds : []),
		]),
	]);

	for (const [id, pool] of changed) {
		const change = changeText(mission.name, replaced.get(id), places.get(id));
		// biome-ignore lint/performance/noAwaitInLoops: one session, one operation at a time
		await saveChange(pool, { change, isNew: made.has(id) }, log, session);
	}
	if (changed.size === 0 && newFile) {
		await log(
			`new file of mission ${mission.name}, at the next map change`,
			session
		);
	}
	return { added, alreadyThere, newFile, serverIds };
}

/** What the staff log says about one pool. */
const changeText = (
	name: string,
	old: readonly string[] = [],
	places: readonly string[] = []
): string =>
	[
		old.length > 0 ? `${name} replaces ${old.join(", ")}` : "",
		places.length > 0 ? `added ${name} for ${places.join(", ")}` : "",
	]
		.filter(Boolean)
		.join("; ");

/** Save one changed or new pool with its version and a staff log line. */
async function saveChange(
	pool: MissionPoolDoc,
	{ change, isNew }: { change: string; isNew: boolean },
	log: AddMissionInput["log"],
	session: Session
): Promise<void> {
	await savePool(pool, isNew, session);
	await keepMissionPoolVersion(pool, change, session);
	await log(
		`${isNew ? "created" : "edited"} mission pool ${pool.name} (${pool._id}), r${pool.revision} at the next map change: ${change}`,
		session
	);
}

const isOn = (entries: readonly MissionPoolEntry[], name: string) =>
	entries.some((e) => e.on && missionKey(e.mission) === missionKey(name));

/** The other names under which earlier versions of the submission play. */
async function earlierNames(
	{ mission, replaces }: AddMissionInput,
	session: Session
): Promise<string[]> {
	const { name, source, submissionId } = mission;
	if (!replaces || submissionId === null) {
		return [];
	}
	const rows = await ServerMissionModel.find({ source, submissionId })
		.select("name")
		.session(session)
		.lean();
	return rows
		.map((row) => row.name)
		.filter((other) => missionKey(other) !== missionKey(name));
}

/**
 * The pool with the mission where it had an earlier version, as often and on
 * or off as that one; the same object when it had none.
 */
function withoutEarlier(
	pool: MissionPoolDoc,
	old: readonly string[],
	{ map, name }: NewServerMission
): MissionPoolDoc {
	const keys = new Set(old.map(missionKey));
	const earlier = pool.entries.filter((e) => keys.has(missionKey(e.mission)));
	const [first] = earlier;
	if (!first) {
		return pool;
	}
	const key = missionKey(name);
	const own = pool.entries.find((e) => missionKey(e.mission) === key);
	const on = (own?.on ?? false) || earlier.some((entry) => entry.on);
	const kept = { ...(own ?? first), map, mission: name, on };
	const place = own ?? first;
	return {
		...pool,
		entries: pool.entries.flatMap((entry) => {
			if (entry === place) {
				return [kept];
			}
			return keys.has(missionKey(entry.mission)) ? [] : [entry];
		}),
		revision: pool.revision + 1,
	};
}

/** The entries with the mission on; switched on again, it keeps its weight. */
function withMission(
	entries: readonly MissionPoolEntry[],
	{ map, name }: NewServerMission
): MissionPoolEntry[] {
	const key = missionKey(name);
	if (entries.some((entry) => missionKey(entry.mission) === key)) {
		return entries.map((entry) =>
			missionKey(entry.mission) === key ? { ...entry, on: true } : entry
		);
	}
	if (entries.length >= MISSION_POOL_ENTRIES_MAX) {
		throw badRequest(
			`A mission pool holds ${MISSION_POOL_ENTRIES_MAX} missions at most`
		);
	}
	return [...entries, { map, mission: name, on: true, weight: 1 }];
}

/** The first pool of a target, named after it. */
function newPool(
	target: MissionTarget,
	place: string,
	mission: NewServerMission,
	pools: readonly MissionPoolDoc[]
): MissionPoolDoc {
	const start = startPool(pools);
	if (target.scope === "global") {
		return { ...start, entries: withMission(start.entries, mission) };
	}
	const { ObjectId } = mongoose.Types;
	const description = `Plays on ${place}, on top of the other missions.`;
	return {
		...start,
		description: description.slice(0, MISSION_POOL_DESCRIPTION_MAX),
		entries: withMission([], mission),
		forAll: false,
		name: freeName(place, pools),
		serverIds: target.scope === "server" ? [new ObjectId(target.serverId)] : [],
		templateIds:
			target.scope === "template" ? [new ObjectId(target.templateId)] : [],
	};
}

async function savePool(
	pool: MissionPoolDoc,
	isNew: boolean,
	session: Session
): Promise<void> {
	if (isNew) {
		await insertPool(pool, session);
		return;
	}
	await MissionPoolModel.updateOne(
		{ _id: pool._id },
		{ $set: { entries: pool.entries, revision: pool.revision } },
		{ session }
	);
}

/** What staff call each target; 400 when one is gone. */
export async function targetNames(
	targets: readonly MissionTarget[],
	session: Session | null = null
): Promise<Map<string, string>> {
	const idsOf = (list: (string | null)[]) => {
		const ids = list.filter((id) => id !== null);
		if (!ids.every((id) => mongoose.isValidObjectId(id))) {
			throw badRequest("Not a server or template id");
		}
		return ids;
	};
	const templates = await ServerTemplateModel.find({
		_id: {
			$in: idsOf(
				targets.map((t) => (t.scope === "template" ? t.templateId : null))
			),
		},
	})
		.select("name")
		.session(session)
		.lean();
	const servers = await GameServerModel.find({
		_id: {
			$in: idsOf(
				targets.map((t) => (t.scope === "server" ? t.serverId : null))
			),
		},
	})
		.select(STAFF_PLACE_FIELDS)
		.session(session)
		.lean();
	const names = new Map<string, string>([
		["global", ALL_SERVERS],
		...templates.map((t): [string, string] => [
			missionTargetKey({ scope: "template", templateId: String(t._id) }),
			t.name,
		]),
		...servers.map((s): [string, string] => [
			missionTargetKey({ scope: "server", serverId: String(s._id) }),
			staffPlace(s).name,
		]),
	]);
	for (const target of targets) {
		if (!names.has(missionTargetKey(target))) {
			throw badRequest(
				target.scope === "template"
					? "This server template no longer exists"
					: "This server is no longer in the registry"
			);
		}
	}
	return names;
}

/**
 * The mission row; true when servers must fetch a new file. A shipped name,
 * or one of another maker, is refused: its servers would play this one.
 */
async function storeMission(
	mission: NewServerMission,
	session: Session
): Promise<boolean> {
	for (const id of [mission.makerId, mission.submissionId]) {
		if (id !== null && !mongoose.isValidObjectId(id)) {
			throw badRequest("Not a maker or submission id");
		}
	}
	const old = await ServerMissionModel.findOne({ name: mission.name })
		.collation({ locale: "en", strength: 2 })
		.session(session)
		.lean<ServerMissionDoc>();
	const sameMaker =
		old?.source === mission.source &&
		(old.makerId ? String(old.makerId) : null) === mission.makerId;
	if (isShipped(mission.name) || (old && !sameMaker)) {
		throw new HttpError(
			409,
			MISSION_NAME_TAKEN.code,
			`There is already a mission named ${mission.name}`
		);
	}
	const sha256 = createHash("sha256").update(mission.popfile).digest("hex");
	const row = {
		bytes: mission.popfile.length,
		label: mission.label.trim(),
		makerId: mission.makerId,
		map: mission.map,
		name: old?.name ?? mission.name,
		needsRafmod: mission.needsRafmod,
		popfile: mission.popfile,
		sha256,
		source: mission.source,
		submissionId: mission.submissionId,
		tier: mission.tier,
		waves: mission.waves,
	};
	if (!old) {
		await ServerMissionModel.create([row], { session });
		return true;
	}
	await ServerMissionModel.updateOne(
		{ _id: old._id },
		{ $set: row },
		{ session }
	);
	return old.sha256 !== sha256;
}

/** The servers whose next map change plays the mission. */
const serversPlaying = (
	known: readonly ServerMission[],
	pools: readonly MissionPoolDoc[],
	templateOf: ReadonlyMap<string, string | null>,
	{ map, name }: NewServerMission
): string[] =>
	[...templateOf]
		.filter(([serverId, templateId]) =>
			playsMission(known, layersOf(pools, serverId, templateId), map, name)
		)
		.map(([serverId]) => serverId);
