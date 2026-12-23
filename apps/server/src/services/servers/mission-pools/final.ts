// The final mission list of one server for staff (titantf/titan#1488): every
// mission with the pool layer it comes from, what the server last said about
// its missions, and what will not play. The rules: ./resolve and ./warnings.
import type { ServerMissionList } from "@hype/contracts/staff-mission-pools";
import { GameServerModel } from "@hype/db";

import { notFound } from "../../../lib/errors";
import { allMissionPools, allMissions, layersOf, makerNames } from "./lookup";
import { finalMissions } from "./resolve";
import { serverStates, toLoad, usesList } from "./states";
import { mapsWithNothingOn, missionFacts, toWarning } from "./warnings";

export async function serverMissionList(
	serverId: string
): Promise<ServerMissionList> {
	const [server, states, pools, known] = await Promise.all([
		GameServerModel.exists({ _id: serverId }),
		serverStates([serverId]),
		allMissionPools(),
		allMissions(),
	]);
	const state = states.get(serverId);
	if (!(server && state)) {
		throw notFound("This server is no longer in the registry");
	}
	const { load, maps, templateId } = state;
	const layers = layersOf(pools, serverId, templateId);
	const current = usesList(load, known, layers, await makerNames(known));
	const missions = finalMissions(known, layers);
	const nothingOn = mapsWithNothingOn(missions);
	const facts = missionFacts({
		current,
		emptyOf: new Set(nothingOn),
		known,
		layers,
		load,
		maps,
	});
	return {
		load: load ? toLoad(load, current) : null,
		maps,
		missions,
		nothingOn,
		serverId,
		warnings: facts.map((fact) => toWarning(fact, "this server")),
	};
}
