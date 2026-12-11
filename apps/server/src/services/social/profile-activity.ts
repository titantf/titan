// The profile activity graph: play and XP per UTC day over the last 53 weeks.
// Read-only: play comes from ServerDisconnect (like the Analysis tab,
// profile-analysis.ts), XP from the XpDay rollup (services/core/xp-day.ts).
// XP per day is only known from the day the rollup shipped: older days carry
// no `xp`, and a player with none at all gets the hours view only.
import type { ActivityDay, ProfileActivity } from "@hype/contracts/social";
import { ACTIVITY_GRAPH_DAYS } from "@hype/contracts/social";
import { ServerDisconnectModel, XpDayModel } from "@hype/db";

const DAY_MS = 86_400_000;
const DAY_SECONDS = DAY_MS / 1000;

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** GET /profiles/:steamId/activity: seconds, sessions and XP per day, oldest first. */
export async function profileActivity(
	steamId: string,
	now = new Date()
): Promise<ProfileActivity> {
	const today = Date.UTC(
		now.getUTCFullYear(),
		now.getUTCMonth(),
		now.getUTCDate()
	);
	const from = today - (ACTIVITY_GRAPH_DAYS - 1) * DAY_MS;
	// Both reads use an index that starts with steamId; at most 371 rows each.
	const [play, xp] = await Promise.all([
		ServerDisconnectModel.aggregate<{
			_id: string;
			seconds: number;
			sessions: number;
		}>([
			{ $match: { createdAt: { $gte: new Date(from) }, steamId } },
			{
				$group: {
					_id: {
						$dateToString: {
							date: "$createdAt",
							format: "%Y-%m-%d",
							timezone: "UTC",
						},
					},
					seconds: { $sum: "$sessionTime" },
					sessions: { $sum: 1 },
				},
			},
		]),
		XpDayModel.find({
			date: { $gte: dayOf(from), $lte: dayOf(today) },
			steamId,
		})
			.select("date xp")
			.lean(),
	]);
	const days = new Map<string, ActivityDay>();
	for (const row of play) {
		days.set(row._id, {
			date: row._id,
			// A day has 86,400 seconds: overlapping or bad session rows never show more.
			seconds: Math.min(Math.max(row.seconds, 0), DAY_SECONDS),
			sessions: row.sessions,
		});
	}
	for (const row of xp) {
		const day = days.get(row.date) ?? {
			date: row.date,
			seconds: 0,
			sessions: 0,
		};
		days.set(row.date, { ...day, xp: Math.max(row.xp ?? 0, 0) });
	}
	return {
		days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
		from: dayOf(from),
		to: dayOf(today),
	};
}
