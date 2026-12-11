"use client";

import type { DisconnectClusters, DisconnectRow } from "@hype/contracts/stats";
import { useQuery } from "@tanstack/react-query";
import { LinkIcon, StarIcon } from "lucide-react";
import type { ReactNode } from "react";

import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";

import { fmt2, formatDateTime } from "./format";
import { Section } from "./stat-tile";

const DESCRIPTION =
	"Disconnects with reason “Disconnect by user.” on the same server and map, each within 30 s of the previous one (last 24 h, latest 1000).";

const sampleRow = (n: number): DisconnectRow => ({
	at: "2026-12-01T12:00:00.000Z",
	id: `sample-${n}`,
	ip: "203.0.113.10:27015",
	map: "pl_upward",
	server: "Titan #1 Payload",
	sessionTime: 1260 + n * 90,
});

/** Layout only: two clusters of three, never shown. */
const SAMPLE_CLUSTERS: DisconnectClusters = {
	available: true,
	clusters: [0, 4].map((first) => ({
		id: `sample-${first}`,
		leader: sampleRow(first),
		members: [1, 2, 3].map((n) => ({ ...sampleRow(first + n), gap: 4 * n })),
	})),
};

function Row({
	icon,
	row,
	gap,
	leader = false,
}: {
	icon: ReactNode;
	row: DisconnectRow;
	gap: string;
	leader?: boolean;
}) {
	return (
		<tr className={leader ? "bg-muted/40" : undefined}>
			<td className="text-muted-foreground px-2 py-1.5">{icon}</td>
			<td className={leader ? "px-2 py-1.5 font-medium" : "px-2 py-1.5"}>
				{row.server || row.ip}
			</td>
			<td className="px-2 py-1.5">{row.map}</td>
			<td className="px-2 py-1.5">{formatDateTime(row.at)}</td>
			<td className="px-2 py-1.5 text-right">
				{fmt2(row.sessionTime / 60)} mins
			</td>
			<td className="px-2 py-1.5 text-right">{gap}</td>
		</tr>
	);
}

/** Moderator research tab: mass-disconnect clusters of the last 24 h. */
export function MassDisconnects() {
	const query = useQuery({
		queryFn: () =>
			api.get<DisconnectClusters>("/api/stats/statistics/disconnects"),
		queryKey: ["stats", "disconnects"],
		retry: (count, error) => !(error instanceof ApiError) && count < 2,
	});
	return (
		<Section description={DESCRIPTION} title="Mass disconnects">
			<QueryView
				data={query.data}
				empty={
					<div className="text-muted-foreground rounded-lg border border-dashed px-4 py-10 text-center text-sm">
						No mass disconnects in the last 24 hours.
					</div>
				}
				error={query.error}
				errorTitle="Couldn't load disconnect logs"
				isEmpty={(data) => data.clusters.length === 0}
				label="Loading mass disconnects"
				loading={query.isPending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_CLUSTERS}
			>
				{(data) => (
					<div className="overflow-x-auto rounded-lg border">
						<table className="w-full text-[13px]">
							<thead className="text-muted-foreground border-b text-xs">
								<tr>
									<th className="px-2 py-1.5 text-left" />
									<th className="px-2 py-1.5 text-left">Server</th>
									<th className="px-2 py-1.5 text-left">Map</th>
									<th className="px-2 py-1.5 text-left">Date</th>
									<th className="px-2 py-1.5 text-right">Session time</th>
									<th className="px-2 py-1.5 text-right">Δ previous</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{data.clusters.flatMap((c) => [
									<Row
										gap="—"
										icon={<StarIcon className="size-3.5" />}
										key={c.id}
										leader
										row={c.leader}
									/>,
									...c.members.map((m) => (
										<Row
											gap={`${m.gap} s`}
											icon={<LinkIcon className="size-3.5" />}
											key={`${c.id}-${m.id}`}
											row={m}
										/>
									)),
								])}
							</tbody>
						</table>
					</div>
				)}
			</QueryView>
		</Section>
	);
}
