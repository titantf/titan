import type { MapDetail } from "@hype/contracts/maps";
import { Num } from "@/components/core/num";
import { UserAvatar } from "@/components/core/user-chip";
import { ViewerDate } from "@/components/core/viewer-date";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatHours } from "../shared/format";
import { recordText, winRate } from "./format";
import { Panel, PanelEmpty } from "./panel";

type Player = Pick<
	MapDetail["topPlayers"][number],
	"avatarUrl" | "name" | "steamId"
>;

function MapPlayer({ player }: { player: Player }) {
	return (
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
			<span className="truncate">{player.name || player.steamId}</span>
			<PlayerLevel steamId={player.steamId} />
		</PlayerLink>
	);
}

/** Most time on the map in the last 30 days. */
export function MapTopPlayers({
	players,
}: {
	players: MapDetail["topPlayers"];
}) {
	return (
		<Panel aside="Last 30 days" id="map-top" title="Top players">
			{players.length > 0 ? (
				<ol className="space-y-1">
					{players.slice(0, 10).map((p, i) => (
						<li
							className="flex items-center gap-3 rounded-lg px-2 py-1.5 odd:bg-muted/40"
							key={p.steamId}
						>
							<span className="w-5 shrink-0 text-right font-display font-extrabold text-muted-foreground tabular-nums">
								{i + 1}
							</span>
							<div className="min-w-0 flex-1">
								<MapPlayer player={p} />
							</div>
							<div className="shrink-0 text-right text-xs tabular-nums">
								<p className="font-semibold text-sm">
									{formatHours(p.secondsPlayed)}
								</p>
								<p className="text-muted-foreground">
									<Num value={p.kills} /> kills
									{p.rounds > 0 ? ` · ${winRate(p.wins, p.rounds)} won` : null}
								</p>
							</div>
						</li>
					))}
				</ol>
			) : (
				<PanelEmpty>No players recorded in the last 30 days.</PanelEmpty>
			)}
		</Panel>
	);
}

/** Fastest and longest rounds, most kills in one life, and whatever comes next. */
export function MapRecords({ records }: { records: MapDetail["records"] }) {
	return (
		<Panel id="map-records" title="Records">
			{records.length > 0 ? (
				<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
					{records.map((r) => {
						const text = recordText(r.kind, r.value);
						return (
							<li className="rounded-lg bg-muted/50 p-3" key={r.kind}>
								<p className="text-muted-foreground text-xs">{text.title}</p>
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
				<PanelEmpty>No records set on this map yet.</PanelEmpty>
			)}
		</Panel>
	);
}
