import type { MapDetail } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import { Num } from "@/components/core/num";
import { countLabel, formatNumber } from "@/lib/format";
import { formatHours } from "../shared/format";
import { formatDuration, winShares } from "./format";
import { Figure, Panel, PanelEmpty } from "./panel";
import { TEAM_FILL, TEAM_TEXT } from "./team";
import { hasPlayStats } from "./view-model";

const HALF = "sm:col-span-3 lg:col-span-1";
const THIRD = "sm:col-span-2 lg:col-span-1";

/** Hours, players, rounds, mean round and who wins: the map in numbers. */
export function MapNumbers({
	detail,
}: {
	detail: Pick<MapDetail, "allTime" | "last30Full">;
}) {
	const { allTime, last30Full } = detail;
	return (
		<Panel id="map-numbers" title="Numbers">
			{hasPlayStats(detail) ? (
				<div className="space-y-5">
					{/* Phone 2 + 2 + 1 wide, tablet 2 + 3, desktop one row of 5: no empty cells. */}
					<dl className="grid grid-cols-2 gap-2 sm:grid-cols-6 lg:grid-cols-5">
						<Figure
							className={HALF}
							label="Hours played"
							value={formatHours(allTime.secondsPlayed)}
						/>
						<Figure
							className={HALF}
							label="Hours, last 30 days"
							value={formatHours(last30Full.secondsPlayed)}
						/>
						<Figure
							className={THIRD}
							detail={`${formatNumber(last30Full.uniquePlayers)} in 30 days`}
							label="Players"
							value={<Num value={allTime.uniquePlayers} />}
						/>
						<Figure
							className={THIRD}
							detail={`${formatNumber(last30Full.rounds)} in 30 days`}
							label="Rounds"
							value={<Num value={allTime.rounds} />}
						/>
						<Figure
							className={cn("col-span-2", THIRD)}
							label="Mean round"
							value={
								allTime.rounds > 0
									? formatDuration(allTime.roundSecondsAvg)
									: "None"
							}
						/>
					</dl>
					<WinBar wins={allTime.wins} />
				</div>
			) : (
				<PanelEmpty>No rounds recorded on this map yet.</PanelEmpty>
			)}
		</Panel>
	);
}

/** RED wins, stalemates and BLU wins as one bar, with the numbers in words. */
export function WinBar({ wins }: { wins: MapDetail["allTime"]["wins"] }) {
	const share = winShares(wins);
	if (share.total === 0) {
		return null;
	}
	const summary = `Of ${countLabel(share.total, "round")}, RED won ${share.red}%, BLU won ${share.blu}%, ${share.stalemate}% ended in a stalemate.`;
	return (
		<div>
			<div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
				<span className={cn("font-semibold", TEAM_TEXT.red)}>
					RED {share.red}%
				</span>
				{share.stalemate > 0 ? (
					<span className="text-muted-foreground text-xs">
						Stalemate {share.stalemate}%
					</span>
				) : null}
				<span className={cn("font-semibold", TEAM_TEXT.blu)}>
					BLU {share.blu}%
				</span>
			</div>
			<div
				aria-label={summary}
				className="flex h-3 overflow-hidden rounded-full bg-muted"
				role="img"
			>
				<span style={{ backgroundColor: TEAM_FILL.red, flexGrow: share.red }} />
				{share.stalemate > 0 ? (
					<span
						className="bg-muted-foreground/45"
						style={{ flexGrow: share.stalemate }}
					/>
				) : null}
				<span style={{ backgroundColor: TEAM_FILL.blu, flexGrow: share.blu }} />
			</div>
		</div>
	);
}
