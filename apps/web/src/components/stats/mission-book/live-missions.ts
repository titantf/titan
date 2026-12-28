// Which MvM missions a server plays now (#4074).
import { bareMap } from "@hype/contracts/server-rotation-rules";

import { pickJoinServer } from "@/components/map-db/detail/view-model";
import type { ServerView } from "@/components/servers/types";

/**
 * Whether a server plays this mission. The game cuts a long map name off, and
 * its map can have the mission's name in it: `mvm_a_adv_b`, mission `adv_b`.
 */
function plays(
	{ state }: Pick<ServerView, "state">,
	map: string,
	id: string
): boolean {
	const mission = state?.mission.toLowerCase();
	if (!(state && mission)) {
		return false;
	}
	const running = bareMap(state.map).toLowerCase();
	return (
		(id === mission || id === `${map}_${mission}`) &&
		(running === map || (running !== "" && id.startsWith(running)))
	);
}

/** The server to join for each mission that is played now. */
export function liveMissions(
	missions: readonly { id: string; map: string }[],
	servers: readonly ServerView[]
): ReadonlyMap<string, ServerView> {
	const running = servers.filter(({ tags }) => tags.includes("mvm"));
	const live = new Map<string, ServerView>();
	for (const { id, map } of running.length > 0 ? missions : []) {
		const server = pickJoinServer(running.filter((one) => plays(one, map, id)));
		if (server) {
			live.set(id, server);
		}
	}
	return live;
}
