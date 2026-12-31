// The boost level of a server for the game (titantf/titan#6311): the `server`
// part of the bootstrap's boosts section, and the short `rev` a held
// `POST /players:revs` answers with, so a level shows in game seconds after a
// boost was placed, taken off, fell asleep or woke.
import { createHash } from "node:crypto";
import {
	nextServerBoostLevel,
	SERVER_BOOST_CHAT_LEVEL,
	SERVER_BOOST_DROPS_LEVEL,
	SERVER_BOOST_DROPS_PER_HOUR,
	SERVER_BOOST_NOMINATE_LEVEL,
	SERVER_BOOST_NOMINATIONS,
	SERVER_BOOST_THANKS_LEVEL,
	type ServerBoostMode,
	serverBoostLevel,
	serverBoostPerks,
	serverBoostPerksNow,
} from "@hype/contracts/server-boosts-rules";
import { GameServerModel, type mongoose, ProfileModel } from "@hype/db";
import type { BoostsSection } from "@hype/game-contract";

import { cached, clearCache } from "../../stats/cache";
import { LISTED_SERVERS } from "../servers-live";
import {
	type CountingBoost,
	countingBoosts,
	type ServerBoostNow,
} from "./active";

type ObjectId = mongoose.Types.ObjectId;

const REVS_KEY = "game:boost-revs";
/**
 * A change of a boost forgets the revs at once (services/live/game-wake.ts);
 * Titan+ that ends or starts writes no boost, so they are read again this often.
 */
const REVS_TTL_MS = 10_000;

const revOf = (boosts: readonly CountingBoost[]): string =>
	createHash("sha256")
		.update(boosts.map(({ id, placedAt }) => `${id}@${+placedAt}`).join())
		.digest("hex")
		.slice(0, 12);

async function loadRevs(): Promise<Map<string, string>> {
	const nodes = await GameServerModel.find(LISTED_SERVERS)
		.select({ _id: 1 })
		.lean();
	const boosts = await countingBoosts(
		nodes.map((node) => node._id),
		new Date()
	);
	const grouped = Map.groupBy(boosts, (boost) => boost.serverId);
	return new Map(
		[...grouped].map(([serverId, list]) => [serverId, revOf(list)])
	);
}

/** `boosts.server.rev` of this server now, up to 10 seconds old. */
export async function serverBoostRev(serverId: ObjectId): Promise<string> {
	const revs = await cached(REVS_KEY, REVS_TTL_MS, loadRevs);
	return revs.get(String(serverId)) ?? revOf([]);
}

/** A boost changed: the next held call reads it. */
export const forgetServerBoostRevs = (): void => clearCache(REVS_KEY);

/** What the game shows and gives on a server with these boosts. */
export async function serverBoostSection(
	{ boosts, xpEndsAt }: ServerBoostNow,
	mode: ServerBoostMode
): Promise<BoostsSection["server"]> {
	const level = serverBoostLevel(boosts.length);
	const next = nextServerBoostLevel(boosts.length);
	const from = (step: number, value: number) => (level >= step ? value : 0);
	const members = [...new Set(boosts.map((boost) => boost.userId))];
	const profiles =
		level >= SERVER_BOOST_CHAT_LEVEL
			? await ProfileModel.find({ userId: { $in: members } })
					.select({ name: 1, steamId: 1, userId: 1 })
					.lean()
			: [];
	const byUser = new Map(profiles.map((row) => [String(row.userId), row]));
	const boosters = members.flatMap((userId) => byUser.get(userId) ?? []);
	return {
		boosts: boosts.length,
		chatMarks: boosters.map(({ steamId }) => steamId),
		dropsPerHour:
			mode === "play"
				? from(SERVER_BOOST_DROPS_LEVEL, SERVER_BOOST_DROPS_PER_HOUR)
				: 0,
		level,
		missing: next?.missing ?? 0,
		nextLevel: next?.level ?? 0,
		nextPerks: next ? serverBoostPerks(next.level, mode) : [],
		nominations: from(SERVER_BOOST_NOMINATE_LEVEL, SERVER_BOOST_NOMINATIONS),
		perks: serverBoostPerksNow(level, mode),
		rev: revOf(boosts),
		thanks:
			level >= SERVER_BOOST_THANKS_LEVEL
				? boosters.flatMap(({ name }) => name || [])
				: [],
		xpEndsAt: xpEndsAt ? Math.ceil(xpEndsAt / 1000) : 0,
	};
}
