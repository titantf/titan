"use client";

import { hasRole } from "@hype/auth/role-rank";
import { serverPlaceCode } from "@hype/game-contract/server-places";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { SlidersHorizontalIcon } from "lucide-react";
import Link from "next/link";
import { ClassIcon } from "@/components/core/class-icon";
import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";
import { AwayMark } from "@/components/core/presence-dot";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { locationOf } from "@/components/servers/locations";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { StaleNote } from "@/components/site/stale-note";
import { PlayerLink } from "@/components/social/profile-hover";
import { missionMapHref } from "@/components/stats/mission-path";
import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { isTfClass } from "@/lib/class-avatar";
import { serverDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { BoostBadge } from "./boosts/boost-badge";
import { ServerBoostPanel } from "./boosts/server-boost-panel";
import { WantBlock } from "./interested/want-later";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { statsPoints } from "./server-detail-panels";
import { ServerAlert, ServerStar } from "./server-favorite";
import { NowAndNext } from "./server-now-next";
import { nobodyText, noWayIn, plusNote } from "./server-status";
import { LineChart } from "./sparkline-chart";
import { SponsorChip } from "./sponsor-chip";
import type { ServerView, StatsResponse } from "./types";
import { serverName, titleCase } from "./utils";

export interface ServerDetailResponse {
	server: ServerView;
	stats: StatsResponse;
	/** False: the status check stopped, so a null `state` means unknown. */
	statusKnown?: boolean;
}

/** "RED", "BLU" or "Spectating". */
const teamName = (team: string): string =>
	team === "spectator" ? "Spectating" : team.toUpperCase();

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
	return (
		<div className="space-y-0.5">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="font-mono text-sm tabular-nums">{value}</dd>
		</div>
	);
}

/** "Virginia (VA)": where the machine runs; just the code when it has no name. */
function placeText(server: ServerView): string {
	const place = serverPlaceCode(server);
	if (!place) {
		return "-";
	}
	const label = locationOf(place)?.label;
	return label && label !== place ? `${label} (${place})` : place;
}

function ServerFacts({ server }: { server: ServerView }) {
	const s = server.state;
	const kept = plusNote(server);
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-sm">Details</CardTitle>
			</CardHeader>
			<CardContent>
				<dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
					<Fact
						label="Map"
						value={
							s ? (
								<Link
									className="hover:underline"
									href={mapHref(s.map)}
									title={s.map}
								>
									{s.mapName || prettyMap(s.map)}
								</Link>
							) : (
								"-"
							)
						}
					/>
					<Fact
						label="Players"
						value={
							s ? (
								<>
									{`${s.players}${s.connecting ? ` (+${s.connecting})` : ""} / ${s.slots}`}
									{kept ? (
										<span className="block font-sans text-muted-foreground text-xs">
											{kept}
										</span>
									) : null}
								</>
							) : (
								"-"
							)
						}
					/>
					<Fact label="Bots" value={s?.bots ?? "-"} />
					{/* Only Mann vs. Machine has waves and a mission. */}
					{s && (s.currentWave || s.totalWaves) ? (
						<Fact label="Wave" value={`${s.currentWave} / ${s.totalWaves}`} />
					) : null}
					{s?.mission ? (
						<Fact
							label="Mission"
							value={
								<Link className="hover:underline" href={missionMapHref(s.map)}>
									{s.missionName}
								</Link>
							}
						/>
					) : null}
					<Fact label="Status" value={s?.status || "-"} />
					<Fact label="Location" value={placeText(server)} />
					<Fact label="Host" value={server.host || "-"} />
					<Fact label="Plugin" value={s?.pluginVersion || "-"} />
					<Fact label="SourceMod" value={s?.smVersion || "-"} />
					<Fact label="Game version" value={s?.gameVersion || "-"} />
					<Fact
						label="Last seen"
						value={
							server.lastHeartbeatAt ? (
								<RelativeTime date={server.lastHeartbeatAt} />
							) : (
								"Never"
							)
						}
					/>
				</dl>
			</CardContent>
		</Card>
	);
}

/** The badge next to the name. */
function onlineWord(server: ServerView, statusKnown = true): string {
	if (server.live) {
		return "Online";
	}
	return statusKnown ? "Offline" : "Status unknown";
}

export function ServerDetail({ initial }: { initial: ServerDetailResponse }) {
	const detail = useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<ServerDetailResponse>(`/api/servers/${initial.server.serverId}`),
		queryKey: serverDetailKey(initial.server.serverId),
		refetchInterval: livePoll(10_000),
		retry: false,
	});
	const { server, stats, statusKnown } = detail.data;
	const { data: viewer } = useMe();
	const s = server.state;
	const points = statsPoints(stats, useHydrated());
	return (
		<div className="space-y-4">
			<PageHeader
				actions={
					<>
						{server.sponsor && hasRole(viewer?.user.role, "root") ? (
							<Button
								nativeButton={false}
								render={
									<Link href={`/servers/sponsored/manage/${server.serverId}`} />
								}
								size="sm"
								variant="outline"
							>
								<SlidersHorizontalIcon /> Manage
							</Button>
						) : null}
						<ServerStar server={server} />
						<CopyAddressButton address={server.address} />
						<ConnectButton
							href={server.connectUrl}
							label={serverName(server)}
							noWay={noWayIn(server, {
								statusKnown: statusKnown === true,
								steamId: viewer?.profile?.steamId,
							})}
							size="sm"
						/>
					</>
				}
				badge={
					<Badge variant={server.live ? "secondary" : "outline"}>
						{onlineWord(server, statusKnown)}
					</Badge>
				}
				description={
					<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<span className="font-mono">
							<Flag
								className="mr-1.5"
								code={server.flagId || server.countryId}
							/>
							{server.countryId} #{server.id} · {server.address}
						</span>
						{server.sponsor ? <SponsorChip sponsor={server.sponsor} /> : null}
						{server.boost ? <BoostBadge boost={server.boost} /> : null}
					</span>
				}
				title={serverName(server)}
			/>
			<StaleNote query={detail} what="The state of this server" />
			{s ? (
				<WantBlock target={{ kind: "server", serverId: server.serverId }} />
			) : null}
			<ServerAlert serverId={server.serverId} />
			<NowAndNext server={server} />
			<ServerBoostPanel server={server} />
			<ServerFacts server={server} />
			<Card className="gap-0 py-0">
				<CardHeader className="py-3">
					<CardTitle className="text-sm">
						Players{" "}
						<span className="font-normal text-muted-foreground text-xs">
							{server.players.length}
						</span>
					</CardTitle>
				</CardHeader>
				<CardContent className="px-0">
					{server.players.length === 0 ? (
						<p className="px-4 py-6 text-center text-muted-foreground text-sm">
							{nobodyText(server.state, statusKnown !== false)}
						</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="pl-4">Player</TableHead>
									<TableHead className="hidden sm:table-cell">Level</TableHead>
									<TableHead>Class</TableHead>
									<TableHead className="hidden sm:table-cell">Team</TableHead>
									<TableHead className="pr-4 text-right">Session</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{server.players.map((p) => (
									<TableRow key={p.steamId}>
										<TableCell className="pl-4 max-sm:w-full max-sm:min-w-0 max-sm:max-w-0 max-sm:overflow-x-clip">
											<PlayerLink
												className="flex min-w-0 items-center gap-2 hover:underline"
												steamId={p.steamId}
											>
												<PlayerPicture player={p} size="sm" />
												<Flag code={p.country} />
												<span className="truncate">{p.name}</span>
												<span className="contents max-sm:hidden">
													<PlayerRole marks steamId={p.steamId} />
													{p.away ? <AwayMark /> : null}
												</span>
											</PlayerLink>
											{/* A phone has no room for these columns, nor for marks by a name. */}
											<span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs sm:hidden">
												{teamName(p.team)}
												<CareerLevelChip
													level={p.level}
													rebirths={p.rebirths}
												/>
												<PlayerRole marks steamId={p.steamId} />
												{p.away ? <AwayMark /> : null}
											</span>
										</TableCell>
										<TableCell className="hidden sm:table-cell">
											<CareerLevelChip level={p.level} rebirths={p.rebirths} />
										</TableCell>
										<TableCell>
											<span className="flex items-center gap-2">
												{isTfClass(p.className) ? (
													<ClassIcon tfClass={p.className} />
												) : null}
												<span className="max-sm:sr-only">
													{titleCase(p.className)}
												</span>
											</span>
										</TableCell>
										<TableCell className="hidden sm:table-cell">
											{teamName(p.team)}
										</TableCell>
										<TableCell className="pr-4 text-right font-mono text-xs">
											<Num value={p.sessionMinutes} />m
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>
			<div className="grid gap-4 lg:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Last 24 hours</CardTitle>
					</CardHeader>
					<CardContent>
						<LineChart points={points.last24h} />
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle className="text-sm">All time (daily peak)</CardTitle>
					</CardHeader>
					<CardContent>
						<LineChart points={points.allTime} />
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
