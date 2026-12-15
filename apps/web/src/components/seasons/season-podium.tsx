import { profileHref } from "@/components/core/user-chip";
import {
	LeaderboardPodium,
	toPodiumEntries,
} from "@/components/leaderboards/podium/leaderboard-podium";
import { LevelBadge } from "./level-badge";
import { formatXp } from "./season-look";

/** The parts of a leaderboard row the podium shows (a SeasonLeaderboardRow). */
export interface PodiumRow {
	level: number;
	player: { avatar: string; name: string; nameColor: string; steamId: string };
	rank: number;
	xp: number;
}

/**
 * The top three of a season on the leaderboard stage (LeaderboardPodium):
 * second, first, third, the winner's plinth tallest and gold, each plaque
 * with the XP and the level hex. Rows 4 and on stay in the table under it.
 */
export function SeasonPodium({
	rows,
	className,
}: {
	/** The board, best first; only the first three are used. */
	rows: PodiumRow[];
	className?: string;
}) {
	return (
		<LeaderboardPodium
			className={className}
			entries={toPodiumEntries(rows, (row) => ({
				avatarUrl: row.player.avatar,
				badge: <LevelBadge level={row.level} size="xs" />,
				href: profileHref(row.player.steamId),
				name: row.player.name,
				steamId: row.player.steamId,
				value: `${formatXp(row.xp)} XP`,
			}))}
			metricLabel="season XP"
		/>
	);
}
