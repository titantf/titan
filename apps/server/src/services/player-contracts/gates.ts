// Who may post and who may take a player contract. Read from what the server
// really has: level from Profile.score (the legacy level curve), account age
// from the OLDEST known join date (Profile.joinedAt, which imported titan
// accounts keep, or User.createdAt; a Titan 1 account has neither and counts
// from the day before which it was there), bans from User.banned/banExpires and the
// Ban history. The site has no mute record (Profile gameSettings.mute is the
// custom sounds toggle), so "muted" cannot be checked; see the report.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { BanModel, type mongoose, ProfileModel, UserModel } from "@hype/db";
import { allServersFilter } from "@hype/db/lib/server-scope";
import { ambientSession } from "@hype/db/lib/tx";

import { oldestJoinDate, TITAN2_FIRST_JOIN } from "../core/join-date";
import { calculateLevel } from "../core/level";
import { tradeBannedAmong } from "../core/trade-bans";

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
	tradeBanned: boolean;
	userId: string;
}

/** A ban for every server, by the account or its SteamID64. */
const siteBanned = async (
	userId: Id,
	steamId: string,
	now: Date,
	session?: Session
): Promise<boolean> =>
	Boolean(
		await BanModel.exists({
			$and: [
				{ $or: [{ userId }, { steamId }] },
				{ $or: [{ permanent: true }, { expiresAt: { $gt: now } }] },
				{ revokedAt: null },
				// A ban limited to some game servers is game-only.
				allServersFilter(),
			],
		}).session(session ?? null)
	);

/**
 * Level, account age, ban state and display name of a user (null: no profile).
 * `knownSteamId`: their SteamID64 when the caller has it, so their bans do not
 * wait for the profile (#3182).
 */
export async function standingOf(
	userId: Id,
	now: Date,
	session?: Session,
	knownSteamId?: string | null
): Promise<Standing | null> {
	const opts = session ? { session } : {};
	const readProfile = async () =>
		await ProfileModel.findOne(
			{ userId },
			{
				avatar: 1,
				joinedAt: 1,
				legacyId: 1,
				name: 1,
				score: 1,
				steamId: 1,
				username: 1,
			},
			opts
		).lean<{
			avatar?: string;
			joinedAt?: Date | null;
			legacyId?: unknown;
			name?: string;
			score?: number;
			steamId: string;
			username?: string;
		}>();
	const readUser = async () =>
		await UserModel.findById(
			userId,
			{ banExpires: 1, banned: 1, createdAt: 1 },
			opts
		).lean();
	const readTradeBan = async () => {
		const [banned = false] = await tradeBannedAmong([{ userId }], now, session);
		return banned;
	};
	// A transaction takes one read at a time; without one all go at once (#3182).
	const [profile, user, early] =
		(session ?? ambientSession())
			? [await readProfile(), await readUser(), null]
			: await Promise.all([
					readProfile(),
					readUser(),
					Promise.all([
						readTradeBan(),
						knownSteamId ? siteBanned(userId, knownSteamId, now) : null,
					]),
				]);
	if (!profile) {
		return null;
	}
	const imported = profile.legacyId !== undefined && profile.legacyId !== null;
	const joined =
		oldestJoinDate(profile.joinedAt, user?.createdAt) ??
		(imported ? TITAN2_FIRST_JOIN : now);
	const userBan =
		user?.banned === true && (!user.banExpires || user.banExpires > now);
	// Bans read with another SteamID64 than the stored one do not count.
	const earlyBan = early && profile.steamId === knownSteamId ? early[1] : null;
	const banned =
		userBan ||
		(earlyBan ?? (await siteBanned(userId, profile.steamId, now, session)));
	const tradeBanned = early ? early[0] : await readTradeBan();
	return {
		accountDays: Math.floor((now.getTime() - joined.getTime()) / DAY_MS),
		avatar: profile.avatar ?? "",
		banned,
		level: calculateLevel(profile.score ?? 0),
		name: profile.name || profile.username || "Player",
		steamId: profile.steamId,
		tradeBanned,
		userId: String(userId),
	};
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function reasonsFor(
	s: Standing,
	minLevel: number,
	minDays: number,
	verb: string
): string[] {
	const reasons: string[] = [];
	if (s.banned) {
		reasons.push(`Banned accounts cannot ${verb}.`);
	}
	if (s.tradeBanned) {
		reasons.push(`Players with a trade ban cannot ${verb}.`);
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
