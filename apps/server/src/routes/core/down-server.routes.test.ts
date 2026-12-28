// "Playing on" while the server is offline (#3559), over HTTP: the profile
// and the launcher follow the server list, the session itself goes on.
import { expect, test } from "bun:test";

import { call, makeUser, setupAppDatabase } from "../market/testing/posts-http";

const { GamePresenceModel, GameServerModel, ProfileModel, ServerLiveModel } =
	await import("@hype/db");
const { liveRowOf } = await import("../../services/servers/live-state/read");
const { seedLive } = await import("../../services/servers/live-state/testing");

setupAppDatabase();

/** What the three answers say about the server. */
interface Me {
	playing?: { server?: string | null } | null;
}
interface Game {
	server: string | null;
}
interface Profile {
	presence: { server?: string | null; state: string };
}

const ADDRESS = "203.0.113.20:27015";

test("nobody is shown on a server that is offline, and they are back with it", async () => {
	const player = await makeUser();
	const { _id: serverId } = await GameServerModel.create({
		address: ADDRESS,
		region: "SEA",
	});
	await seedLive(serverId, {
		hostname: "titan.tf HK | x1000",
		map: "mvm_decoy",
		players: 1,
	});
	const joinedAt = new Date(Date.now() - 20 * 60_000);
	await GamePresenceModel.create({
		installId: "install-3559",
		lastSeenAt: new Date(),
		map: "mvm_decoy",
		name: "Heavy",
		serverId,
		sessionId: "session-3559",
		startedAt: joinedAt,
		steamId: player.steamId,
		userId: player.id,
	});
	await ProfileModel.updateOne(
		{ steamId: player.steamId },
		{
			$set: {
				lastPlayedAt: joinedAt,
				serverIp: ADDRESS,
				status: "titan.tf HK | x1000",
			},
		}
	);

	const poll = (online: boolean) =>
		ServerLiveModel.updateOne(
			{ serverId },
			{ $set: { "a2s.polledAt": new Date(), online } }
		);
	const read = async <T>(path: string): Promise<T> => {
		const res = await call("GET", path, { user: player });
		expect(res.status).toBe(200);
		return (await res.json()) as T;
	};
	/** The server each place names, or null. */
	const shown = async () => {
		const [me, game, profile] = await Promise.all([
			read<Me>("/core/me"),
			read<Game>("/core/me/game"),
			read<Profile>(`/social/profiles/${player.steamId}`),
		]);
		return {
			game: game.server,
			listed: (await liveRowOf(serverId)) !== null,
			me: me.playing?.server ?? null,
			profile: profile.presence.server ?? null,
			state: profile.presence.state,
		};
	};
	const on = {
		game: "[HK] x1000",
		listed: true,
		me: "x1000",
		profile: "x1000",
		state: "playing",
	};

	await poll(true);
	expect(await shown()).toEqual(on);
	await poll(false);
	expect(await shown()).toEqual({
		game: null,
		listed: false,
		me: null,
		profile: null,
		state: "offline",
	});
	await poll(true);
	expect(await shown()).toEqual(on);

	const sessions = await GamePresenceModel.find({
		steamId: player.steamId,
	}).lean();
	expect(sessions.map((s) => [s.sessionId, s.endedAt ?? null])).toEqual([
		["session-3559", null],
	]);
});
