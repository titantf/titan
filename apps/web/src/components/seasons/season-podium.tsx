import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { profileHref } from "@/components/core/user-chip";
import {
	LeaderboardPodium,
	toPodiumEntries,
} from "@/components/leaderboards/podium/leaderboard-podium";
import { PodiumMerc } from "@/components/leaderboards/podium/podium-merc";
import { formatXp } from "@/components/seasons/season-look";
import { LevelBadge } from "./level-badge";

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
export function SeasonPodium<Row extends PodiumRow>({
	rows,
	accent,
	className,
	metricLabel = "season XP",
	valueLabel = (row) => `${formatXp(row.xp)} XP`,
}: {
	/** The board, best first; only the first three are used. */
	rows: Row[];
	/** The light behind the stage, e.g. the season's colour. */
	accent?: string;
	className?: string;
	/** What the board ranks by ("Top three by kills"); default season XP. */
	metricLabel?: string;
	/** A plaque's value ("1,204 kills"); default the season XP. */
	valueLabel?: (row: Row) => string;
}) {
	return (
		<LeaderboardPodium
			accent={accent}
			className={className}
			entries={toPodiumEntries(
				rows,
				(row, rank) => ({
					avatarUrl: row.player.avatar,
					badge: (
						<BadgeTrigger
							className="inline-flex"
							request={{
								family: "season",
								name: row.player.name,
								season: row.level,
								steamId: row.player.steamId,
							}}
						>
							<LevelBadge level={row.level} size="xs" />
						</BadgeTrigger>
					),
					figure: (
						<PodiumMerc
							avatarUrl={row.player.avatar}
							href={profileHref(row.player.steamId)}
							name={row.player.name}
							rank={rank}
							steamId={row.player.steamId}
						/>
					),
					href: profileHref(row.player.steamId),
					name: row.player.name,
					steamId: row.player.steamId,
					value: valueLabel(row),
				}),
				(row) => row.rank
			)}
			metricLabel={metricLabel}
		/>
	);
}
