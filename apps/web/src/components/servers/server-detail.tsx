"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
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
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { Flag } from "@/components/core/flag";
import { LevelNum, Num } from "@/components/core/num";
import { PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { serverDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { LineChart } from "./sparkline-chart";
import { chartTimeLabel } from "./sparkline-geometry";
import type { ServerView, StatsResponse } from "./types";
import { regionName, titleCase } from "./utils";

export interface ServerDetailResponse {
	server: ServerView;
	stats: StatsResponse;
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
	return (
		<div className="space-y-0.5">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="font-mono text-sm tabular-nums">{value}</dd>
		</div>
	);
}

function ServerFacts({ server }: { server: ServerView }) {
	const s = server.state;
	return (
		<Card>
			<CardContent>
				<dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
					<Fact
						label="Map"
						value={
							s ? (
								<Link
									className="hover:underline"
									href={`/maps/${encodeURIComponent(s.map)}` as Route}
								>
									{s.map}
								</Link>
							) : (
								"-"
							)
						}
					/>
					<Fact
						label="Players"
						value={
							s
								? `${s.players}${s.connecting ? ` (+${s.connecting})` : ""} / ${s.slots}`
								: "0 / 0"
						}
					/>
					<Fact label="Bots" value={s?.bots ?? 0} />
					<Fact
						label="Wave"
						value={
							s && (s.currentWave || s.totalWaves)
								? `${s.currentWave} / ${s.totalWaves}`
								: "-"
						}
					/>
					<Fact label="Mission" value={s?.mission ? s.missionName : "-"} />
					<Fact label="Status" value={s?.status || "-"} />
					<Fact label="Region" value={regionName(server.region)} />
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

export function ServerDetail({ initial }: { initial: ServerDetailResponse }) {
	const { data } = useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<ServerDetailResponse>(`/api/servers/${initial.server.serverId}`),
		queryKey: serverDetailKey(initial.server.serverId),
		refetchInterval: livePoll(10_000),
		retry: false,
	});
	const { server, stats } = data;
	const s = server.state;
	const hydrated = useHydrated();
	return (
		<div className="space-y-4">
			<PageHeader
				actions={
					<>
						<CopyAddressButton address={server.address} />
						<ConnectButton
							href={server.connectUrl}
							label={server.alias || server.address}
							size="sm"
						/>
					</>
				}
				badge={
					<Badge variant={server.live ? "secondary" : "outline"}>
						{server.live ? "Online" : "Offline"}
					</Badge>
				}
				description={
					<span className="font-mono">
						<Flag className="mr-1.5" code={server.flagId || server.countryId} />
						{server.countryId} #{server.id} · {server.address}
					</span>
				}
				title={s?.hostname ?? server.address}
			/>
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
							No registered players on this server right now.
						</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="pl-4">Player</TableHead>
									<TableHead>Level</TableHead>
									<TableHead>Class</TableHead>
									<TableHead>Team</TableHead>
									<TableHead className="pr-4 text-right">Session</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{server.players.map((p) => (
									<TableRow key={p.steamId}>
										<TableCell className="pl-4">
											<PlayerLink
												className="flex items-center gap-2 hover:underline"
												steamId={p.steamId}
											>
												<Avatar size="sm">
													<AvatarImage alt="" src={smallAvatar(p.avatar)} />
													<ClassAvatarFallback seed={p.name} />
												</Avatar>
												<Flag code={p.country} />
												{p.name}
												{p.plus ? (
													<Badge variant="secondary">Titan+</Badge>
												) : null}
											</PlayerLink>
										</TableCell>
										<TableCell className="font-mono text-xs">
											<LevelNum value={p.level} />
										</TableCell>
										<TableCell>{titleCase(p.className)}</TableCell>
										<TableCell>
											{p.team === "spectator"
												? "Spectating"
												: p.team.toUpperCase()}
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
						<LineChart
							points={stats.last24h.map((p) => ({
								label: chartTimeLabel(p.date, hydrated),
								value: p.players,
							}))}
						/>
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle className="text-sm">All time (daily peak)</CardTitle>
					</CardHeader>
					<CardContent>
						<LineChart
							points={stats.allTime.map((p) => ({
								label: p.day,
								value: p.players,
							}))}
						/>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
