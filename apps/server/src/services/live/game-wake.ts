// Feed routes that wake the game long-polls (services/game/long-poll): the
// plugins of a game server hold `GET /rcon` and `POST /players:revs` open,
// and the commit that concerns them answers the call. These routes publish no
// hint and no data: they name a server, a player or the build, and the held
// call reads again itself.
import {
	GamePlayerRevModel,
	GameVersionModel,
	RconCommandModel,
} from "@hype/db";

import {
	rconWakeKey,
	revWakeKey,
	VERSION_WAKE_KEY,
	wakeGamePolls,
} from "../game/long-poll/wake";
import type { LiveRoute } from "./mapper";
import { ANY_CHANGE, idOf } from "./mapper";

export const gameWakeRoutes = (): LiveRoute[] => [
	{
		// Every writer inserts (staff console, casino and contract rewards);
		// inside a transaction the insert arrives when it commits.
		collection: RconCommandModel.collection.collectionName,
		name: "wake:rcon",
		needs: ["serverId"],
		notify: (doc) => {
			const serverId = idOf(doc, "serverId");
			if (serverId) {
				wakeGamePolls(rconWakeKey(serverId));
			}
		},
		operations: ["insert"],
	},
	{
		// Revs are only ever raised, by game events and by the rev watcher.
		collection: GamePlayerRevModel.collection.collectionName,
		name: "wake:revs",
		needs: ["steamId"],
		notify: (doc) => {
			const steamId = idOf(doc, "steamId");
			if (steamId) {
				wakeGamePolls(revWakeKey(steamId));
			}
		},
		operations: ["insert", "update", "replace"],
	},
	{
		collection: GameVersionModel.collection.collectionName,
		name: "wake:version",
		notify: () => {
			wakeGamePolls(VERSION_WAKE_KEY);
		},
		operations: ANY_CHANGE,
	},
];
