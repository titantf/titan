"use client";

import type {
	ServerSessionRow,
	ServerUsageRow,
	StatisticsData,
} from "@hype/contracts/stats";
import { Badge } from "@hype/ui/components/badge";
import { type Column, DataTable } from "./data-table";
import { fmt1, formatSession } from "./format";
import { hasServerSessions } from "./series-data";
import { EmptyPanel } from "./series-panels";
import { statNum } from "./stat-num";
import { Section } from "./stat-tile";

const usageColumns: Column<ServerUsageRow>[] = [
	{
		cell: (r) => (
			<span className="flex flex-col">
				<span className="font-medium">{r.server}</span>
				<span className="font-mono text-[11px] text-muted-foreground">
					{r.ip}
				</span>
			</span>
		),
		header: "Server",
		id: "server",
		sort: (r) => r.server,
	},
	{
		align: "right",
		cell: (r) => statNum(r.sessions),
		header: "Joins",
		id: "sessions",
		sort: (r) => r.sessions,
	},
	{
		align: "right",
		cell: (r) => fmt1(r.playtimeHours),
		header: "Playtime (h)",
		id: "playtime",
		sort: (r) => r.playtimeHours,
	},
];

const SESSION_WINDOWS = ["24h", "1w", "1M", "1y", "all"] as const;
const sessionColumns: Column<ServerSessionRow>[] = [
	{
		cell: (r) => (
			<span className="flex min-w-0 items-center gap-2">
				{r.live ? <Badge variant="outline">live</Badge> : null}
				<span className="flex min-w-0 flex-col">
					<span className="whitespace-normal break-words font-medium">
						{r.name}
					</span>
					<span className="truncate text-[11px] text-muted-foreground">
						{r.country ? `${r.country} · ` : ""}
						{r.ip}
					</span>
				</span>
			</span>
		),
		fit: "name",
		header: "Server",
		id: "server",
		sort: (r) => r.name,
	},
	...SESSION_WINDOWS.map(
		(w): Column<ServerSessionRow> => ({
			align: "right",
			cell: (r) => statNum(r.windows[w].sessions),
			header: `Sessions (${w === "all" ? "total" : w})`,
			id: `s-${w}`,
			sort: (r) => r.windows[w].sessions,
		})
	),
	...SESSION_WINDOWS.map(
		(w): Column<ServerSessionRow> => ({
			align: "right",
			cell: (r) => formatSession(r.windows[w].avgSeconds),
			header: `Avg. (${w === "all" ? "all time" : w})`,
			id: `a-${w}`,
			sort: (r) => r.windows[w].avgSeconds,
		})
	),
	...SESSION_WINDOWS.map(
		(w): Column<ServerSessionRow> => ({
			align: "right",
			cell: (r) => formatSession(r.windows[w].seconds),
			header: `Time (${w === "all" ? "all time" : w})`,
			id: `t-${w}`,
			sort: (r) => r.windows[w].seconds,
		})
	),
];

const USAGE_TABLES = [
	{ key: "all", title: "Joins and playtime, all time" },
	{ key: "month", title: "Joins and playtime, last month" },
] as const;

/** Servers tab: sessions and playtime per game server. */
export function ServerSessions({ s }: { s: StatisticsData["servers"] }) {
	if (!hasServerSessions(s)) {
		return (
			<EmptyPanel
				description="Sessions and playtime per server show here once players join a Titan server."
				title="No server sessions recorded yet"
			/>
		);
	}
	return (
		<div className="space-y-6">
			<Section
				description="A session counts here once the player has left. The tables below count every join."
				title="Finished sessions per server"
			>
				<DataTable
					caption="Finished sessions per server"
					columns={sessionColumns}
					defaultSort={{ desc: true, id: "s-all" }}
					name="server-sessions"
					pageSize={50}
					rowKey={(r) => r.ip}
					rows={s.table}
					search={(r) => `${r.name} ${r.ip}`}
					searchPlaceholder="Filter servers…"
				/>
			</Section>
			<div className="grid gap-6 lg:grid-cols-2">
				{USAGE_TABLES.map(({ key, title }) => (
					<Section key={key} title={title}>
						<DataTable
							caption={title}
							columns={usageColumns}
							defaultSort={{ desc: true, id: "sessions" }}
							name="server-usage"
							pageSize={20}
							rowKey={(r) => r.ip}
							rows={s[key]}
						/>
					</Section>
				))}
			</div>
		</div>
	);
}
