import type { MapDetail } from "@hype/contracts/maps";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { UserAvatar } from "@/components/core/user-chip";
import { ViewerDate } from "@/components/core/viewer-date";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { PlayerLink } from "@/components/social/profile-hover";
import { missionMapHref } from "@/components/stats/mission-path";
import { formatHours } from "../shared/format";
import { recordText, shownRecords, winRate } from "./format";
import { Panel, PanelEmpty } from "./panel";
import { killsRecorded } from "./view-model";

type Player = Pick<
	MapDetail["topPlayers"][number],
	"avatarUrl" | "name" | "steamId"
>;

function MapPlayer({ player }: { player: Player }) {
	return (
		<span className="flex min-w-0 items-center gap-2">
			<PlayerLink
				className="flex min-w-0 items-center gap-2 font-medium hover:underline"
				steamId={player.steamId}
			>
				<UserAvatar
					user={{
						avatar: player.avatarUrl ?? "",
						name: player.name,
						steamId: player.steamId,
					}}
				/>
				<ReadFlairName className="truncate" steamId={player.steamId}>
					{player.name || player.steamId}
				</ReadFlairName>
			</PlayerLink>
			{/* Beside the link: a badge is a button, and a link cannot hold one. */}
			<PlayerBadges steamId={player.steamId} />
		</span>
	);
}

/** Kills, on a map that records them, and the share of rounds won. */
function Results({
	kills,
	player,
}: {
	kills: boolean;
	player: MapDetail["topPlayers"][number];
}) {
	const won =
		player.rounds > 0 ? `${winRate(player.wins, player.rounds)} won` : null;
	if (!(kills || won)) {
		return null;
	}
	return (
		<p className="text-muted-foreground">
			{kills ? (
				<>
					<Num value={player.kills} /> {player.kills === 1 ? "kill" : "kills"}
				</>
			) : null}
			{kills && won ? " · " : null}
			{won}
		</p>
	);
}

/** Most time on the map in the last 30 days. */
export function MapTopPlayers({
	players,
	survival = false,
}: {
	players: MapDetail["topPlayers"];
	/** Players only run and hide here: no kills. */
	survival?: boolean;
}) {
	const kills = !survival && killsRecorded(players);
	return (
		<Panel aside="Last 30 days" id="map-top" title="Top players">
			{players.length > 0 ? (
				<ol className="space-y-1">
					{players.slice(0, 10).map((p, i) => (
						<li
							className="flex items-center gap-3 rounded-lg px-2 py-1.5 odd:bg-muted/40"
							key={p.steamId}
						>
							<span className="min-w-7 shrink-0 whitespace-nowrap text-right font-display font-extrabold text-muted-foreground tabular-nums">
								{i + 1}
							</span>
							<div className="min-w-0 flex-1">
								<MapPlayer player={p} />
							</div>
							<div className="shrink-0 text-right text-xs tabular-nums">
								<p className="font-semibold text-sm">
									{formatHours(p.secondsPlayed)}
								</p>
								<Results kills={kills} player={p} />
							</div>
						</li>
					))}
				</ol>
			) : (
				<PanelEmpty>
					No play time by player recorded in the last 30 days.
				</PanelEmpty>
			)}
		</Panel>
	);
}

/** Fastest and longest rounds, most kills in one life, and whatever comes next. */
export function MapRecords({
	missionsMap,
	records,
}: {
	/** An MvM map: its records are the times of its missions. */
	missionsMap: string | null;
	records: MapDetail["records"];
}) {
	return (
		<Panel id="map-records" title="Records">
			{records.length > 0 ? (
				<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
					{shownRecords(records).map((r) => {
						const text = recordText(r.kind, r.value);
						return (
							<li className="rounded-lg bg-muted/50 p-3" key={r.kind}>
								<p className="text-muted-foreground text-xs">
									{r.title ?? text.title}
								</p>
								<p className="font-display font-extrabold text-2xl tabular-nums leading-tight">
									{text.value}
								</p>
								<div className="mt-1 flex items-center justify-between gap-2 text-xs">
									{r.player ? (
										<MapPlayer player={r.player} />
									) : (
										<span className="text-muted-foreground">Team record</span>
									)}
									{r.at ? (
										<span className="shrink-0 text-muted-foreground">
											<ViewerDate at={r.at} />
										</span>
									) : null}
								</div>
							</li>
						);
					})}
				</ul>
			) : (
				<PanelEmpty>
					{missionsMap ? (
						<>
							Records here are the best times of each mission.{" "}
							<Link
								className="underline underline-offset-2"
								href={missionMapHref(missionsMap)}
							>
								See the MvM records
							</Link>
						</>
					) : (
						"No records set on this map yet."
					)}
				</PanelEmpty>
			)}
		</Panel>
	);
}
