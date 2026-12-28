// The game side of server templates (titantf/titan#690): what a server applies
// on its map after the map configs ran. The pool and the off plugins of a
// template come with GET /maps/pool and GET /plugins/wanted.
import type { mongoose } from "@hype/db";
import type { ConfigsCurrentResponse } from "@hype/game-contract";

import { configFor } from "../configs";
import { withModePlugins } from "../plugin-uploads/manifest";
import { offOnServer } from "../plugins";
import { templateOfServer, templateRef } from "./lookup";
import { currentConfigs } from "./resolve";

type Id = mongoose.Types.ObjectId;

/** GET /api/game/v1/configs/current?map=: settings and plugins for this map. */
export async function configsForServer(
	serverId: Id,
	map: string
): Promise<ConfigsCurrentResponse> {
	const template = await templateOfServer(serverId);
	const [resolved, off] = await Promise.all([
		configFor(serverId, map, template),
		offOnServer(serverId, template),
	]);
	// Plugins admins uploaded for this map's game mode load with it (#1749).
	return withModePlugins(
		serverId,
		map,
		currentConfigs(resolved, template ? templateRef(template) : null, off)
	);
}
