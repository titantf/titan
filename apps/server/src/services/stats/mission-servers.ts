// The game servers of the MvM runs (#1893), called what the chat calls them:
// "[HK] x1000", never their address.
import type { MissionRunServer } from "@hype/contracts/mission-runs";
import {
	GameServerModel,
	NovusMissionCompletionModel,
	ServerLiveModel,
} from "@hype/db";
import { serverPlaceCode } from "@hype/game-contract/server-places";

import { serverLabel } from "../chat/server-names";
import { serverRegion } from "../servers/format";
import { cached, STALE_MS } from "./cache";
import { WITH_PAGE } from "./mission-run-item";

const NAMES_CACHE_MS = 60_000;
const CHOICES_CACHE_MS = 10 * 60_000;

/** Every registered server by id. Two of one name get a number. */
export const runServers = (): Promise<Map<string, MissionRunServer>> =>
	cached(
		"mission-runs:servers",
		NAMES_CACHE_MS,
		async () => {
			const [servers, live] = await Promise.all([
				GameServerModel.find()
					.select("address alias countryId enabled region")
					.sort({ _id: 1 })
					.lean(),
				ServerLiveModel.find().select("serverId hostname").lean(),
			]);
			const hosts = new Map(
				live.map((row) => [String(row.serverId), row.hostname ?? ""])
			);
			const seen = new Map<string, number>();
			return new Map(
				servers.map((server) => {
					const id = String(server._id);
					const label = serverLabel({
						alias: server.alias ?? "",
						hostname: hosts.get(id) ?? "",
						ip: server.address,
						place: serverPlaceCode({
							countryId: server.countryId,
							region: serverRegion(server),
						}),
					});
					const nth = (seen.get(label) ?? 0) + 1;
					seen.set(label, nth);
					return [
						id,
						{
							// A server that was taken off the site has no page.
							id: server.enabled ? id : null,
							name: nth > 1 ? `${label} ${nth}` : label,
						},
					] as const;
				})
			);
		},
		STALE_MS
	);

/**
 * The servers with a finished run that has a page, by name. The ones with only
 * runs that do not count are left out, unless `invalid` asks for those too.
 */
export const playedServers = (
	invalid = false
): Promise<{ id: string; name: string }[]> =>
	cached(
		`mission-runs:played-servers:${invalid}`,
		CHOICES_CACHE_MS,
		async () => {
			const [ids, servers] = await Promise.all([
				NovusMissionCompletionModel.distinct("serverId", {
					...WITH_PAGE,
					...(invalid ? {} : { invalid: null }),
					serverId: { $type: "objectId" },
				}),
				runServers(),
			]);
			return ids
				.flatMap((id) => {
					const name = servers.get(String(id))?.name;
					return name ? [{ id: String(id), name }] : [];
				})
				.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
		},
		STALE_MS
	);
