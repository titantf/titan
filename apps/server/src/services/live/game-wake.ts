// Feed routes that wake the game long-polls (services/game/long-poll): the
// plugins of a game server hold `GET /rcon`, `POST /players:revs` and
// `GET /private-messages` open, and the commit that concerns them answers the call. These routes publish no
// hint and no data: they name a server, a player or the build, and the held
// call reads again itself.
import {
	GamePlayerRevModel,
	GameVersionModel,
	PrivateMessageModel,
	RconCommandModel,
	ServerBoostModel,
} from "@hype/db";

import {
	BOOST_WAKE_KEY,
	MESSAGE_WAKE_KEY,
	rconWakeKey,
	revWakeKey,
	VERSION_WAKE_KEY,
	wakeGamePolls,
} from "../game/long-poll/wake";
import { forgetServerBoostRevs } from "../servers/boosts/game";
import { ANY_CHANGE, idOf, type LiveRoute } from "./mapper";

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
	{
		// A boost that moves changes two servers and names one: every held call
		// looks at its own. Boosts are placed a few times a day.
		collection: ServerBoostModel.collection.collectionName,
		name: "wake:boosts",
		notify: () => {
			forgetServerBoostRevs();
			wakeGamePolls(BOOST_WAKE_KEY);
		},
		operations: ANY_CHANGE,
	},
	{
		// Written on the website or on a game server (#1967).
		collection: PrivateMessageModel.collection.collectionName,
		name: "wake:messages",
		notify: () => {
			wakeGamePolls(MESSAGE_WAKE_KEY);
		},
		operations: ["insert"],
	},
];
