"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import { useState } from "react";
import { Flag } from "@/components/core/flag";
import { serverFlag, serverPlace } from "@/components/servers/server-place";
import { RelativeTime } from "@/components/site/relative-time";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

import { statsPoints } from "./server-detail-panels";
import { LineChart } from "./sparkline-chart";
import type { ServerView, StatsResponse } from "./types";
import { serverName } from "./utils";

/** Layout only: a day of samples and a month of daily peaks, never shown. */
const SAMPLE_STATS: StatsResponse = {
	allTime: Array.from({ length: 30 }, (_, n) => ({
		day: `2026-11-${String(n + 1).padStart(2, "0")}`,
		players: 20 + ((n * 7) % 12),
	})),
	last24h: Array.from({ length: 24 }, (_, n) => ({
		date: `2026-12-01T${String(n).padStart(2, "0")}:00:00.000Z`,
		players: 8 + ((n * 5) % 16),
	})),
};

function StatsCharts({ stats }: { stats: StatsResponse }) {
	// Fetched in the browser only (never server-rendered): local time.
	const points = statsPoints(stats, true);
	return (
		<div className="space-y-5">
			<section className="space-y-2">
				<h3 className="font-medium text-sm">Last 24 hours</h3>
				<LineChart points={points.last24h} />
			</section>
			<section className="space-y-2">
				<h3 className="font-medium text-sm">
					All time{" "}
					<span className="font-normal text-muted-foreground text-xs">
						peak count for each day
					</span>
				</h3>
				<LineChart points={points.allTime} />
			</section>
		</div>
	);
}

export function ServerStatsCharts({ address }: { address: string }) {
	const { data, isPending, isLoadingError } = useQuery({
		queryFn: () => api.get<StatsResponse>("/api/servers/stats", { address }),
		queryKey: ["servers", "stats", address],
		staleTime: 60_000,
	});
	if (isLoadingError) {
		return (
			<p className="text-muted-foreground text-sm">Could not load stats.</p>
		);
	}
	return (
		<SkeletonOf
			data={isPending ? null : data}
			label="Loading player charts"
			sample={SAMPLE_STATS}
		>
			{(stats) => <StatsCharts stats={stats} />}
		</SkeletonOf>
	);
}

/** Info button: technical details tooltip + click for player charts. */
export function ServerInfoButton({ server }: { server: ServerView }) {
	const [open, setOpen] = useState(false);
	const s = server.state;
	return (
		<>
			<Tooltip>
				<TooltipTrigger
					render={
						<Button
							aria-label="Server details"
							onClick={() => setOpen(true)}
							size="icon-xs"
							variant="ghost"
						/>
					}
				>
					<InfoIcon />
				</TooltipTrigger>
				<TooltipContent className="text-[11px] tabular-nums leading-relaxed">
					<div>Host: {server.host || "-"}</div>
					<div>Plugin: {s?.pluginVersion || "-"}</div>
					<div>SourceMod: {s?.smVersion || "-"}</div>
					<div>Game: {s?.gameVersion || "-"}</div>
					<div>IP: {server.address}</div>
					<div>Node: {server.nodeId || "-"}</div>
					<div>
						{s ? "Seen" : "Last seen"}:{" "}
						{server.lastHeartbeatAt ? (
							<RelativeTime date={server.lastHeartbeatAt} />
						) : (
							"Never"
						)}
					</div>
				</TooltipContent>
			</Tooltip>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>
							<Flag
								className="mr-2"
								code={serverFlag(server)}
								label={serverPlace(server)}
							/>
							{serverName(server)}
						</DialogTitle>
						<DialogDescription>
							Players online (humans, bots excluded).
						</DialogDescription>
					</DialogHeader>
					{open ? <ServerStatsCharts address={server.address} /> : null}
				</DialogContent>
			</Dialog>
		</>
	);
}
