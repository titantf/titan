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
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@hype/ui/components/hover-card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
	BotIcon,
	CircleDashedIcon,
	EyeIcon,
	FlameIcon,
	LockIcon,
	MapPinIcon,
	ShieldIcon,
	SparklesIcon,
	StarIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { Flag } from "@/components/core/flag";
import { LiveStatus } from "@/components/live/live-status";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { formatNumber } from "@/lib/format";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { ServerInfoButton } from "./server-info";
import type {
	BrowserResponse,
	BrowserSection,
	LivePlayer,
	RegionAggregate,
	ServerView,
} from "./types";
import { REGIONS, titleCase } from "./utils";

const SECTION_ICONS: Record<string, LucideIcon> = {
	dailyraid: ZapIcon,
	featured: StarIcon,
	full: FlameIcon,
	highperformance: SparklesIcon,
	lfp: CircleDashedIcon,
	machineattacks: BotIcon,
	mvm: ShieldIcon,
	new: MapPinIcon,
};

const CONNECT_RE = /^[\w.-]+:\d{1,5}$/u;

/**
 * Live server browser: updated by live hints (`servers`); polls every 5 s
 * while the live stream is down (legacy refreshed api/servers.html every
 * 5000 ms).
 */
export function ServerBrowser({
	initial,
	region,
	connect,
}: {
	initial: BrowserResponse | null;
	region: string;
	connect?: string;
}) {
	const { data, isError, dataUpdatedAt } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () =>
			api.get<BrowserResponse>("/api/servers", region ? { region } : undefined),
		queryKey: serverBrowserKey(region),
		refetchInterval: livePoll(5000),
		retry: false,
		refetchIntervalInBackground: false,
	});

	// Discord seed links: /servers?connect=<host:port> opens Steam.
	useEffect(() => {
		if (connect && CONNECT_RE.test(connect)) {
			window.location.href = `steam://connect/${connect}`;
		}
	}, [connect]);

	if (!data) {
		return isError ? (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>Server list unavailable</EmptyTitle>
					<EmptyDescription>Retrying in a few seconds…</EmptyDescription>
				</EmptyHeader>
			</Empty>
		) : null;
	}

	const byId = new Map(data.servers.map((s) => [s.serverId, s]));

	return (
		<div className="space-y-4">
			<RegionCards active={region} regions={data.regions} />
			{data.dailyRaid ? (
				<div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
					<ZapIcon className="size-4" />
					<span>
						Play on servers running{" "}
						<span className="font-medium">{data.dailyRaid.gamemode}</span> for
						2X gems and 2X experience points!
					</span>
					<Link
						className="ml-auto text-muted-foreground text-xs underline-offset-4 hover:underline"
						href={data.dailyRaid.href as Route}
					>
						{data.dailyRaid.postId ? "Daily raid post" : "Daily raids"}
					</Link>
				</div>
			) : null}
			{data.sections.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No servers online</EmptyTitle>
						<EmptyDescription>
							No game server has sent a heartbeat in the last 3 minutes.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				data.sections.map((section) => (
					<ServerSection
						key={section.key}
						section={section}
						servers={section.serverIds
							.map((id) => byId.get(id))
							.filter((s): s is ServerView => Boolean(s))}
					/>
				))
			)}
			<p className="flex items-center justify-center gap-1.5 text-center text-muted-foreground text-xs">
				<LiveStatus pollingText="Refreshed every 5 seconds" /> · updated{" "}
				<RelativeTime date={dataUpdatedAt || data.updatedAt} />
			</p>
		</div>
	);
}

function RegionCards({
	regions,
	active,
}: {
	regions: RegionAggregate[];
	active: string;
}) {
	const byRegion = new Map(regions.map((r) => [r.region, r]));
	const cards = REGIONS.filter(
		(r) =>
			r.id === "ALL" ||
			["SEA", "EU", "US"].includes(r.id) ||
			(byRegion.get(r.id)?.servers ?? 0) > 0
	);
	return (
		<div className="grid grid-cols-2 gap-2 md:grid-cols-4">
			{cards.map((r) => {
				const agg = byRegion.get(r.id);
				const isActive = active === r.slug;
				return (
					<Link
						className={cn(
							"group rounded-lg border p-3 transition-colors hover:bg-muted/50",
							isActive && "bg-brand/15 hover:bg-brand/20"
						)}
						href={(r.slug ? `/servers/${r.slug}` : "/servers") as Route}
						key={r.id}
					>
						<div className="flex items-center justify-between text-sm">
							<span className="flex items-center gap-2 font-medium">
								<span aria-hidden="true">{r.flag}</span>
								{r.label}
							</span>
							<span className="font-mono text-muted-foreground text-xs tabular-nums">
								{agg ? `${agg.players}/${agg.slots}` : "-"}
							</span>
						</div>
						<div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
							<div
								className="h-full rounded-full bg-foreground transition-[width]"
								style={{ width: `${Math.min(100, agg?.width ?? 5)}%` }}
							/>
						</div>
					</Link>
				);
			})}
		</div>
	);
}

function ServerSection({
	section,
	servers,
}: {
	section: BrowserSection;
	servers: ServerView[];
}) {
	const Icon = SECTION_ICONS[section.key];
	return (
		<Card className="gap-0 py-0">
			<CardHeader className="border-b py-3">
				<CardTitle className="flex items-center gap-2 text-sm">
					{Icon ? <Icon className="size-4 text-muted-foreground" /> : null}
					{section.title}
					<span className="font-normal text-muted-foreground text-xs">
						{servers.filter((s) => s.live).length} online
					</span>
				</CardTitle>
			</CardHeader>
			<CardContent className="px-0">
				<ServerTable servers={servers} />
			</CardContent>
		</Card>
	);
}

export function ServerTable({ servers }: { servers: ServerView[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead className="hidden w-24 pl-4 md:table-cell">
						Server
					</TableHead>
					<TableHead>Gamemode</TableHead>
					<TableHead>Map</TableHead>
					<TableHead className="hidden lg:table-cell">Mission</TableHead>
					<TableHead className="hidden md:table-cell">Wave</TableHead>
					<TableHead className="hidden xl:table-cell">Status</TableHead>
					<TableHead>Players</TableHead>
					<TableHead className="hidden md:table-cell" />
					<TableHead className="w-28 pr-4 text-right" />
				</TableRow>
			</TableHeader>
			<TableBody>
				{servers.map((s) => (
					<ServerRow key={s.serverId} server={s} />
				))}
			</TableBody>
		</Table>
	);
}

function ServerRow({ server }: { server: ServerView }) {
	const s = server.state;
	const dead = !s;
	const full = s ? s.players >= s.slots && s.slots > 0 : false;
	return (
		<TableRow className={cn(dead && "bg-muted/40 text-muted-foreground")}>
			<TableCell className="hidden pl-4 font-mono text-xs md:table-cell">
				<Flag className="mr-1.5" code={server.flagId || server.countryId} />
				{server.countryId} #{server.id}
			</TableCell>
			<TableCell className="max-w-64">
				<div className="flex items-center gap-1.5">
					{s?.locked ? (
						<Tooltip>
							<TooltipTrigger render={<span />}>
								<LockIcon className="size-3.5 text-warning" />
							</TooltipTrigger>
							<TooltipContent>
								This server is locked with a password
							</TooltipContent>
						</Tooltip>
					) : null}
					<Link
						className="truncate font-medium hover:underline"
						href={`/servers/${server.serverId}` as Route}
					>
						{s ? s.hostname : "-"}
					</Link>
					{server.dailyRaid ? (
						<Tooltip>
							<TooltipTrigger render={<span />}>
								<Badge variant="secondary">Daily raid</Badge>
							</TooltipTrigger>
							<TooltipContent>
								This server is running the daily raid gamemode! Play for DOUBLED
								gems and experience points!
							</TooltipContent>
						</Tooltip>
					) : null}
					{s?.seeding ? (
						<Tooltip>
							<TooltipTrigger render={<span />}>
								<Badge
									className={cn(s.players - s.bots === 0 && "opacity-60")}
									variant="outline"
								>
									+50% XP
								</Badge>
							</TooltipTrigger>
							<TooltipContent>Seeding enabled (+50% XP)</TooltipContent>
						</Tooltip>
					) : null}
				</div>
			</TableCell>
			<TableCell className="whitespace-nowrap">
				{s ? (
					<Link
						className="hover:underline"
						href={`/maps/${encodeURIComponent(s.map)}` as Route}
					>
						{s.mapName}
					</Link>
				) : (
					"-"
				)}
			</TableCell>
			<TableCell className="hidden lg:table-cell">
				{s?.mission ? s.missionName : "-"}
			</TableCell>
			<TableCell className="hidden font-mono text-xs tabular-nums md:table-cell">
				{s && (s.currentWave !== 0 || s.totalWaves !== 0)
					? `${s.currentWave} / ${s.totalWaves}`
					: "-"}
			</TableCell>
			<TableCell className="hidden text-muted-foreground text-xs xl:table-cell">
				{s?.status || "-"}
			</TableCell>
			<TableCell
				className={cn(
					"whitespace-nowrap font-mono text-xs tabular-nums",
					full && "font-semibold"
				)}
			>
				{s ? (
					<>
						{s.players}
						{s.connecting > 0 ? (
							<span className="text-muted-foreground"> (+{s.connecting})</span>
						) : null}{" "}
						/ {s.slots}
					</>
				) : (
					"0 / 0"
				)}
			</TableCell>
			<TableCell className="hidden md:table-cell">
				<PlayerIcons players={server.players} />
			</TableCell>
			<TableCell className="pr-4">
				<div className="flex items-center justify-end gap-1">
					<ConnectButton
						href={server.connectUrl}
						label={server.alias || server.address}
					/>
					<CopyAddressButton address={server.address} />
					<ServerInfoButton server={server} />
				</div>
			</TableCell>
		</TableRow>
	);
}

const TEAM_STYLES: Record<LivePlayer["team"], string> = {
	blu: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
	red: "bg-red-500/15 text-red-800 dark:text-red-300",
	spectator: "bg-muted text-muted-foreground",
};

const CLASS_ABBR: Record<string, string> = {
	demoman: "De",
	engineer: "En",
	heavy: "Hv",
	medic: "Md",
	pyro: "Py",
	scout: "Sc",
	sniper: "Sn",
	soldier: "So",
	spy: "Sp",
};

function PlayerIcons({ players }: { players: LivePlayer[] }) {
	if (players.length === 0) {
		return null;
	}
	return (
		<div className="flex max-w-56 flex-wrap gap-0.5">
			{players.map((p) => (
				<HoverCard key={p.steamId}>
					<HoverCardTrigger
						render={
							<Link
								aria-label={p.name}
								className={cn(
									"inline-flex h-5 min-w-5 items-center justify-center rounded px-0.5 font-mono text-[10px]",
									TEAM_STYLES[p.team]
								)}
								href={`/u/${p.steamId}` as Route}
								prefetch={false}
							/>
						}
					>
						{p.team === "spectator" ? (
							<EyeIcon className="size-3" />
						) : (
							(CLASS_ABBR[p.className] ?? "?")
						)}
					</HoverCardTrigger>
					<HoverCardContent className="w-60">
						<div className="flex items-center gap-3">
							<Avatar>
								<AvatarImage alt="" src={smallAvatar(p.avatar)} />
								<ClassAvatarFallback seed={p.name} />
							</Avatar>
							<div className="min-w-0 space-y-0.5 text-xs">
								<div className="flex items-center gap-1.5 font-medium text-sm">
									<Flag code={p.country} />
									<span className="truncate">{p.name}</span>
									{p.plus ? <Badge variant="secondary">Titan+</Badge> : null}
								</div>
								<div className="text-muted-foreground">
									Lvl {formatNumber(p.level)} · {titleCase(p.className)} ·{" "}
									{p.team === "spectator" ? "Spectating" : p.team.toUpperCase()}
								</div>
								<div className="text-muted-foreground">
									Session: {formatNumber(p.sessionMinutes)}m
								</div>
							</div>
						</div>
					</HoverCardContent>
				</HoverCard>
			))}
		</div>
	);
}
