// Who may post and who may take a player contract. Read from what the server
// really has: level from Profile.score (the legacy level curve), account age
// from the OLDEST known join date (Profile.joinedAt, which imported titan
// accounts keep, or User.createdAt), bans from User.banned/banExpires and the
// Ban history. The site has no mute record (Profile gameSettings.mute is the
// custom sounds toggle), so "muted" cannot be checked; see the report.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { BanModel, type mongoose, ProfileModel, UserModel } from "@hype/db";
import { allServersFilter } from "@hype/db/lib/server-scope";

import { calculateLevel } from "../core/level";

type Id = mongoose.Types.ObjectId | string;
type Session = mongoose.ClientSession | undefined;

const DAY_MS = 86_400_000;

export interface Standing {
	accountDays: number;
	avatar: string;
	banned: boolean;
	level: number;
	name: string;
	steamId: string;
	userId: string;
}

/** Level, account age, ban state and display name of a user (null: no profile). */
export async function standingOf(
	userId: Id,
	now: Date,
	session?: Session
): Promise<Standing | null> {
	const opts = session ? { session } : {};
	const [profile, user] = await Promise.all([
		ProfileModel.findOne(
			{ userId },
			{ avatar: 1, joinedAt: 1, name: 1, score: 1, steamId: 1, username: 1 },
			opts
		).lean(),
		UserModel.findById(
			userId,
			{ banExpires: 1, banned: 1, createdAt: 1 },
			opts
		).lean(),
	]);
	if (!profile) {
		return null;
	}
	const joined = [profile.joinedAt, user?.createdAt]
		.filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()))
		.map((d) => d.getTime());
	const oldest = joined.length > 0 ? Math.min(...joined) : now.getTime();
	const userBan =
		user?.banned === true && (!user.banExpires || user.banExpires > now);
	const activeBan = userBan
		? null
		: await BanModel.exists({
				$and: [
					{ $or: [{ userId }, { steamId: profile.steamId }] },
					{ $or: [{ permanent: true }, { expiresAt: { $gt: now } }] },
					{ revokedAt: null },
					// A ban limited to some game servers is game-only.
					allServersFilter(),
				],
			}).session(session ?? null);
	return {
		accountDays: Math.floor((now.getTime() - oldest) / DAY_MS),
		avatar: profile.avatar ?? "",
		banned: userBan || Boolean(activeBan),
		level: calculateLevel(profile.score ?? 0),
		name: profile.name || profile.username || "Player",
		steamId: profile.steamId,
		userId: String(userId),
	};
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

function reasonsFor(
	s: Standing,
	minLevel: number,
	minDays: number,
	verb: string
): string[] {
	const reasons: string[] = [];
	if (s.banned) {
		reasons.push(`Banned accounts cannot ${verb}.`);
	}
	if (s.level < minLevel) {
		reasons.push(
			`You need level ${minLevel} to ${verb}. You are level ${s.level}.`
		);
	}
	if (s.accountDays < minDays) {
		reasons.push(
			`Your account must be ${days(minDays)} old to ${verb}. Yours is ${days(s.accountDays)} old.`
		);
	}
	return reasons;
}

/** Why `s` may not post a job (empty: allowed). */
export const authorReasons = (s: Standing): string[] =>
	reasonsFor(
		s,
		L.authorMinLevel,
		L.authorMinAccountDays,
		"post a workshop contract"
	);

/** Why `s` may not take a job (empty: allowed). */
export const completerReasons = (s: Standing): string[] =>
	reasonsFor(
		s,
		L.completerMinLevel,
		L.completerMinAccountDays,
		"take a workshop contract"
	);
