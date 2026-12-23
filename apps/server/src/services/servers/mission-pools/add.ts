// One mission into mission pools (titantf/titan#1488): the step that lets an
// approved Mission Maker mission (titantf/titan#1490) or an uploaded one play.
// It only ever adds. A target without a pool gets one, and ./resolve lays a
// template's or a server's pool on top of what is there, so no server is left
// with only this mission; a new pool for all starts with every installed one.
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
	targets: readonly MissionTarget[];
}

export interface AddMissionResult {
	/** Targets whose pool now has it on. */
	added: MissionTarget[];
	/** Targets whose pool had it on before. */
	alreadyThere: MissionTarget[];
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

	const before = await allMissionPools(session);
	const added: MissionTarget[] = [];
	const alreadyThere: MissionTarget[] = [];
	const changed = new Map<string, MissionPoolDoc>();
	const places = new Map<string, string[]>();
	const pools = [...before];
	const made = new Set<string>();
	for (const target of targets) {
		const place = names.get(missionTargetKey(target)) ?? "";
		const pool = poolOfTarget(before, target);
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
		if (!changed.has(id)) {
			const next = {
				...pool,
				entries: withMission(pool.entries, mission),
				revision: pool.revision + 1,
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
		const where = (places.get(id) ?? []).join(", ");
		const change = `added ${mission.name} for ${where}`;
		// biome-ignore lint/performance/noAwaitInLoops: one session, one operation at a time
		await savePool(pool, made.has(id), session);
		await keepMissionPoolVersion(pool, change, session);
		await log(
			`${made.has(id) ? "created" : "edited"} mission pool ${pool.name} (${id}), r${pool.revision} at the next map change: ${change}`,
			session
		);
	}
	if (changed.size === 0 && newFile) {
		await log(
			`new file of mission ${mission.name}, at the next map change`,
			session
		);
	}
	return { added, alreadyThere, serverIds };
}

const isOn = (entries: readonly MissionPoolEntry[], name: string) =>
	entries.some((e) => e.on && missionKey(e.mission) === missionKey(name));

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
async function targetNames(
	targets: readonly MissionTarget[],
	session: Session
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
