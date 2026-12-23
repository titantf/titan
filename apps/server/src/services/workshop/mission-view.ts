// The Mission Maker part of a submission page (titantf/titan#1531). Every field
// is picked by name, so the mission file never leaves the server this way:
// ./mission-copy is the one route that sends it.
import { missionKey } from "@hype/contracts/staff-mission-pools";
import type { WorkshopMissionView } from "@hype/contracts/workshop";
import { GameServerModel, ServerMissionModel } from "@hype/db";

import { shownRole } from "../../lib/staff-buttons";
import { publicServerName } from "../servers/costs";
import { liveHostnames } from "../servers/live-names";
import {
	allMissionPools,
	allMissions,
	layersOf,
	serversWithTemplate,
} from "../servers/mission-pools/lookup";
import { finalMissions } from "../servers/mission-pools/resolve";
import { type Actor, isModerator, type ObjectId } from "./common";
import { missionOf } from "./mission-rules";

/** The servers whose mission pool has this submission's mission on now. */
async function serversWith(
	submissionId: ObjectId
): Promise<WorkshopMissionView["servers"]> {
	// By review record, not by name: a new version may have another file name.
	const stored = await ServerMissionModel.find({ submissionId })
		.select("name")
		.lean<{ name: string }[]>();
	if (stored.length === 0) {
		return [];
	}
	const names = new Set(stored.map(({ name }) => missionKey(name)));
	const [known, pools, templateOf] = await Promise.all([
		allMissions(),
		allMissionPools(),
		serversWithTemplate(),
	]);
	const ids = [...templateOf]
		.filter(([serverId, templateId]) =>
			finalMissions(known, layersOf(pools, serverId, templateId)).some(
				(mission) => mission.on && names.has(missionKey(mission.name))
			)
		)
		.map(([serverId]) => serverId);
	if (ids.length === 0) {
		return [];
	}
	const [servers, hostnames] = await Promise.all([
		// Servers staff hid from the server list stay hidden here too.
		GameServerModel.find({ _id: { $in: ids }, enabled: { $ne: false } })
			.select("alias")
			.lean<{ _id: ObjectId; alias?: string | null }[]>(),
		liveHostnames(),
	]);
	return servers
		.map(({ _id, alias }) => {
			const id = String(_id);
			return { id, name: publicServerName(alias, hostnames.get(id)) };
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Null for a submission that is not a mission from the Mission Maker. */
export async function loadMissionView(
	doc: {
		_id: ObjectId;
		deleted?: boolean | null;
		mission?: unknown;
		result?: string | null;
		type?: string | null;
		userId: unknown;
	},
	actor: Actor | null
): Promise<WorkshopMissionView | null> {
	const mission = missionOf(doc);
	if (!mission) {
		return null;
	}
	const staff = isModerator(actor?.role);
	// The checks and the saved mission are for its maker and staff.
	const inside = staff || (actor !== null && String(doc.userId) === actor.id);
	return {
		allowCopy: mission.allowCopy === true,
		approvedVersion: mission.approvedVersion ?? null,
		canReview:
			isModerator(shownRole(actor?.role)) &&
			!doc.deleted &&
			(doc.result ?? "pending") === "pending",
		checks: inside
			? mission.checks.map(({ level, message }) => ({ level, message }))
			: [],
		credits: mission.credits,
		map: mission.map,
		needsRafmod: mission.needsRafmod === true,
		servers: mission.approvedVersion ? await serversWith(doc._id) : [],
		slug: inside ? mission.slug : null,
		tier: mission.tier,
		version: mission.version,
		waveList: mission.waveList.map(({ credits, robots, tanks }) => ({
			credits,
			robots,
			tanks,
		})),
	};
}
