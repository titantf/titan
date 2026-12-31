"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";
import { formatDayUtc } from "@/lib/format";

import { type ChartPoint, LineChart } from "./sparkline-chart";
import { chartTimeLabel } from "./sparkline-geometry";
import type { MapInfo, ServerView, StatsResponse } from "./types";

/**
 * A server's player counts as chart points: every sample of the last 24
 * hours (`local`: in the browser's time zone, once hydrated) and the daily
 * peak of all time.
 */
export function statsPoints(
	stats: StatsResponse,
	local: boolean
): { allTime: ChartPoint[]; last24h: ChartPoint[] } {
	return {
		allTime: stats.allTime.map((p) => ({
			label: formatDayUtc(p.day),
			value: p.players,
		})),
		last24h: stats.last24h.map((p) => ({
			label: chartTimeLabel(p.date, local),
			value: p.players,
		})),
	};
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-2 rounded-2xl bg-card p-4">
			<h3 className="font-semibold text-sm">{title}</h3>
			{children}
		</section>
	);
}

/**
 * How busy the server has been (the last 24 hours, the daily peak of all
 * time) and how busy its current map is across Titan (the last 30 days).
 */
export function ServerHistory({
	stats,
	map,
}: {
	stats: StatsResponse;
	map: string | null;
}) {
	const hydrated = useHydrated();
	const mapInfo = useQuery({
		enabled: Boolean(map),
		queryFn: () =>
			api.get<MapInfo>(
				`/api/servers/maps/info/${encodeURIComponent(map ?? "")}`
			),
		queryKey: ["servers", "map-info", map],
		staleTime: 5 * 60_000,
	});
	const history = mapInfo.data?.history ?? [];
	const points = statsPoints(stats, hydrated);
	return (
		<section aria-labelledby="server-history" className="space-y-3">
			<h2
				className="font-display font-extrabold text-3xl uppercase leading-none"
				id="server-history"
			>
				How busy it gets
			</h2>
			<div className="grid gap-3 lg:grid-cols-3">
				<Panel title="Last 24 hours">
					<LineChart points={points.last24h} />
				</Panel>
				<Panel title="Busiest moment of each day">
					<LineChart points={points.allTime} />
				</Panel>
				{map && history.length > 0 ? (
					<Panel title="This map on every server, last 30 days">
						<LineChart
							points={history.map((h) => ({
								label: formatDayUtc(h.day),
								value: h.peak,
							}))}
						/>
					</Panel>
				) : null}
			</div>
		</section>
	);
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="space-y-0.5">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="text-sm tabular-nums">{value}</dd>
		</div>
	);
}

/** The technical details, for players and staff who need them. */
export function ServerFacts({ server }: { server: ServerView }) {
	const s = server.state;
	const none = "None";
	return (
		<section aria-labelledby="server-facts" className="space-y-3">
			<h2
				className="font-semibold text-muted-foreground text-sm"
				id="server-facts"
			>
				Details
			</h2>
			<dl className="grid grid-cols-2 gap-4 rounded-2xl bg-card p-4 sm:grid-cols-4">
				<Fact label="Bots" value={s?.bots ?? 0} />
				<Fact
					label="Wave"
					value={
						s && s.totalWaves > 0 ? `${s.currentWave} of ${s.totalWaves}` : none
					}
				/>
				<Fact label="Mission" value={s?.mission ? s.missionName : none} />
				<Fact label="Status" value={s?.status || none} />
				<Fact label="Host" value={server.host || none} />
				<Fact label="Plugin" value={s?.pluginVersion || none} />
				<Fact label="SourceMod" value={s?.smVersion || none} />
				<Fact label="Game version" value={s?.gameVersion || none} />
				<Fact
					label="Last heartbeat"
					value={
						server.lastHeartbeatAt ? (
							<RelativeTime date={server.lastHeartbeatAt} />
						) : (
							"Never"
						)
					}
				/>
				<Fact label="Server number" value={`#${server.id}`} />
			</dl>
		</section>
	);
}
