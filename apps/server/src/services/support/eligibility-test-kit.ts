// Test helper: give a test player the record every staff application asks
// for (#500): playtime, days played, level, a linked Discord. Account age
// comes from the profile's `joinedAt`, which each test sets itself.
import { ELIGIBILITY_RULES } from "@hype/contracts/staff-eligibility";
import {
	AccountModel,
	AdminXpEventModel,
	mongoose,
	ProfileModel,
	RoleGrantModel,
	ServerConnectModel,
	ServerPlaytimeModel,
} from "@hype/db";

import { xpForLevel } from "../core/level";

const DAY = 86_400_000;
const rules = Object.values(ELIGIBILITY_RULES);
const most = (pick: (r: (typeof rules)[number]) => number | undefined) =>
	Math.max(0, ...rules.map((r) => pick(r) ?? 0));

/** Enough of every signal for the strictest position. */
export const ELIGIBLE = {
	activeDays: most((r) => r.activeDays?.days) + 1,
	hours: most((r) => r.hours) + 50,
	/** Lifetime XP for a few levels over the highest bar. */
	score: xpForLevel(most((r) => r.level) + 5),
} as const;

/** Seed playtime, joins on distinct days, XP and a Discord link. */
export async function makeEligible(userId: string, steamId: string) {
	const now = Date.now();
	await Promise.all([
		ServerPlaytimeModel.updateOne(
			{ steamId },
			{ $max: { total: ELIGIBLE.hours * 3600 }, $set: { userId } },
			{ upsert: true }
		),
		ServerConnectModel.insertMany(
			Array.from({ length: ELIGIBLE.activeDays }, (_, i) => ({
				createdAt: new Date(now - i * DAY - 60_000),
				steamId,
				userId,
			}))
		),
		ProfileModel.updateOne({ userId }, { $max: { score: ELIGIBLE.score } }),
		AccountModel.collection.insertOne({
			accountId: `discord-${userId}`,
			createdAt: new Date(now),
			providerId: "discord",
			updatedAt: new Date(now),
			userId: new mongoose.Types.ObjectId(userId),
		}),
	]);
}

/** Seed a moderator's record (#1509): days on the team and handled reports. */
export async function makeModeratorRecord(
	userId: string,
	steamId: string,
	{
		cases = most((r) => r.staffCases?.cases),
		days = most((r) => r.moderatorDays) + 1,
	}: { cases?: number; days?: number } = {}
) {
	const now = Date.now();
	await Promise.all([
		RoleGrantModel.updateOne(
			{ steamId },
			{ $set: { flags: "o", staffSince: new Date(now - days * DAY), userId } },
			{ upsert: true }
		),
		AdminXpEventModel.insertMany(
			Array.from({ length: cases }, (_, i) => ({
				createdAt: new Date(now - i * DAY - 60_000),
				key: `report:${userId}-${i}:grant`,
				kind: "grant" as const,
				source: "report" as const,
				sourceId: `${userId}-${i}`,
				userId,
				xp: 0,
			}))
		),
	]);
}
