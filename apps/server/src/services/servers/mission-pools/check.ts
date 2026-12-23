// What a mission pool would do wrong, told before it is saved
// (titantf/titan#1488). Every server the pool reaches is worked out twice, with
// the saved pools and with the draft, and only what the draft adds is told.
// Nothing is stored. The facts and their words: ./warnings.
import {
	MISSION_WARNING_KINDS,
	type MissionPoolCheck,
	type MissionPoolCheckBody,
	type MissionWarning,
	type ServerMission,
} from "@hype/contracts/staff-mission-pools";
import { GameServerModel, mongoose } from "@hype/db";

import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "../format";
import { liveHostnames } from "../live-names";
import {
	allMissionPools,
	allMissions,
	layersOf,
	type MissionPoolDoc,
	makerNames,
	serversReached,
	serversWithTemplate,
} from "./lookup";
import { finalMissions } from "./resolve";
import { missionPoolGone } from "./shared";
import { type ServerState, serverStates, usesList } from "./states";
import {
	type MissionFact,
	missionFacts,
	placesInWords,
	toWarning,
} from "./warnings";

const toIds = (ids: readonly string[]) =>
	ids.map((id) => new mongoose.Types.ObjectId(id));

/** The draft as a stored pool: new, or the saved one with the changes. */
const draftDoc = (
	{ entries, forAll, serverIds, templateIds }: MissionPoolCheckBody,
	old: MissionPoolDoc | undefined
): MissionPoolDoc => ({
	_id: old?._id ?? new mongoose.Types.ObjectId(),
	description: old?.description ?? "",
	entries,
	forAll,
	name: old?.name ?? "",
	revision: (old?.revision ?? 0) + 1,
	serverIds: toIds(serverIds),
	templateIds: toIds(templateIds),
	updatedAt: old?.updatedAt ?? new Date(),
});

/** Every pool as it would be: a place of the draft leaves the pool it had. */
function withDraft(
	saved: readonly MissionPoolDoc[],
	draft: MissionPoolDoc
): MissionPoolDoc[] {
	const taken = new Set(
		[...draft.serverIds, ...draft.templateIds].map((id) => String(id))
	);
	const left = (ids: mongoose.Types.ObjectId[]) =>
		ids.filter((id) => !taken.has(String(id)));
	return [
		...saved
			.filter((pool) => String(pool._id) !== String(draft._id))
			.map((pool) => ({
				...pool,
				forAll: pool.forAll && !draft.forAll,
				serverIds: left(pool.serverIds),
				templateIds: left(pool.templateIds),
			})),
		draft,
	];
}

const factKey = ({ kind, map }: MissionFact) => `${kind} ${map}`;

/** What is in `after` and not in `before`, mission by mission. */
function newFacts(
	before: readonly MissionFact[],
	after: readonly MissionFact[]
): MissionFact[] {
	const had = new Map(
		before.map((fact) => [factKey(fact), new Set(fact.missions)])
	);
	return after.flatMap((fact) => {
		const old = had.get(factKey(fact));
		if (!old) {
			return [fact];
		}
		const missions = fact.missions.filter((name) => !old.has(name));
		return missions.length > 0 ? [{ ...fact, missions }] : [];
	});
}

/**
 * Missions the draft switches on for every server, on a map that no server
 * has. One server without the map is no mistake for a pool for all. A server
 * that plays Mann vs. Machine without a map pool may have any map.
 */
function onNoServer(
	known: readonly ServerMission[],
	saved: readonly MissionPoolDoc[],
	draft: MissionPoolDoc,
	states: readonly ServerState[]
): MissionFact[] {
	const pooled = states.flatMap((state) => (state.maps ? [state.maps] : []));
	const anyMap = states.some((state) => !state.maps && state.load);
	if (!draft.forAll || anyMap || pooled.length === 0) {
		return [];
	}
	const maps = new Set(pooled.flat());
	const wasOn = new Set(
		finalMissions(known, layersOf(saved, "", null))
			.filter((mission) => mission.on)
			.map((mission) => mission.name)
	);
	const lost = new Map<string, string[]>();
	for (const mission of finalMissions(known, layersOf([draft], "", null))) {
		const map = mission.map.toLowerCase();
		if (mission.on && !wasOn.has(mission.name) && !maps.has(map)) {
			lost.set(map, [...(lost.get(map) ?? []), mission.name]);
		}
	}
	return [...lost].map(([map, missions]) => ({ kind: "map", map, missions }));
}

/** Server names by id, in the order of the staff lists. */
async function serverNames(): Promise<Map<string, string>> {
	const [servers, live] = await Promise.all([
		GameServerModel.find().select(STAFF_PLACE_FIELDS).lean(),
		liveHostnames(),
	]);
	return new Map(
		servers
			.map((server) => {
				const id = String(server._id);
				return { ...staffPlace(server, live.get(id)), id };
			})
			.sort(byPlace)
			.map(({ id, name }): [string, string] => [id, name])
	);
}

interface CheckInput {
	draft: MissionPoolDoc;
	known: readonly ServerMission[];
	makers: ReadonlyMap<string, string>;
	/** Every pool as it would be. */
	next: readonly MissionPoolDoc[];
	/** The draft's saved pool. */
	old: MissionPoolDoc | undefined;
	saved: readonly MissionPoolDoc[];
}

/** What gets wrong on one server with the draft. */
function factsOfServer(
	{ draft, known, makers, next, old, saved }: CheckInput,
	serverId: string,
	{ load, maps, templateId }: ServerState
): MissionFact[] {
	const before = layersOf(saved, serverId, templateId);
	// A map that neither version of the pool names plays as it did before.
	const emptyOf = new Set(
		[...(old?.entries ?? []), ...draft.entries].map((entry) =>
			entry.map.toLowerCase()
		)
	);
	const current = usesList(load, known, before, makers);
	const facts = (layers: typeof before) =>
		missionFacts({ current, emptyOf, known, layers, load, maps });
	return newFacts(facts(before), facts(layersOf(next, serverId, templateId)));
}

export async function checkMissionPool(
	body: MissionPoolCheckBody
): Promise<MissionPoolCheck> {
	const [saved, known, templateOf, names] = await Promise.all([
		allMissionPools(),
		allMissions(),
		serversWithTemplate(),
		serverNames(),
	]);
	const old = saved.find((pool) => String(pool._id) === body.poolId);
	if (body.poolId && !old) {
		throw missionPoolGone();
	}
	const draft = draftDoc(body, old);
	const reached = serversReached([draft], templateOf).concat(
		old ? serversReached([old], templateOf) : []
	);
	const [states, makers] = await Promise.all([
		serverStates([...new Set(reached)]),
		makerNames(known),
	]);
	const next = withDraft(saved, draft);

	// The same thing on many servers is one warning with their names.
	const found = new Map<string, { fact: MissionFact; places: string[] }>();
	for (const [serverId, name] of names) {
		const state = states.get(serverId);
		const facts = state
			? factsOfServer(
					{ draft, known, makers, next, old, saved },
					serverId,
					state
				)
			: [];
		for (const fact of facts) {
			const key = JSON.stringify([fact.kind, fact.map, fact.missions]);
			const same = found.get(key) ?? { fact, places: [] };
			same.places.push(name);
			found.set(key, same);
		}
	}
	const rank = ({ kind }: MissionWarning) =>
		MISSION_WARNING_KINDS.indexOf(kind);
	return {
		warnings: [
			...onNoServer(known, saved, draft, [...states.values()]).map((fact) =>
				toWarning(fact, "any server")
			),
			...[...found.values()].map(({ fact, places }) =>
				toWarning(fact, placesInWords(places))
			),
		].sort((a, b) => rank(a) - rank(b) || a.map.localeCompare(b.map)),
	};
}
