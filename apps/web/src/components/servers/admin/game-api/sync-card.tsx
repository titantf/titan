"use client";

import { Badge } from "@hype/ui/components/badge";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Num } from "@/components/core/num";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { adminGameSyncKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { PanelCard } from "../panel-card";
import { InstallsTable } from "./installs-table";
import { SuspensionStatus } from "./suspension-status";
import { TrustSelect } from "./trust-select";
import type { SyncView } from "./types";

/** One server's sync health; nothing is read while no server is picked. */
export const useServerSync = (serverId: string | null) =>
	useQuery({
		enabled: serverId !== null,
		queryFn: () =>
			api.get<SyncView>(`/api/game/v1/admin/servers/${serverId}/sync`),
		queryKey: adminGameSyncKey(serverId ?? ""),
		refetchInterval: livePoll(30_000),
	});

/**
 * One server's sync health: trust, open sessions, suspension, event and
 * budget counters for the last hour, plugin installs and recent alerts.
 * Live hints refresh it; polls every 30 s while the live stream is down.
 */
export function SyncCard({
	name,
	serverId,
}: {
	/** The server's name, once the list is here. */
	name?: string;
	serverId: string;
}) {
	const qc = useQueryClient();
	const sync = useServerSync(serverId);
	const refresh = () =>
		qc.invalidateQueries({ queryKey: adminGameSyncKey(serverId) });
	const view = sync.data;
	return (
		<PanelCard
			contentClassName="space-y-4 p-4"
			title={name ? `Sync status: ${name}` : "Sync status"}
		>
			<QueryState
				empty={null}
				error={firstLoadError(sync)}
				errorTitle="Couldn't load the sync view"
				isEmpty={!view}
				loading={sync.isPending}
				onRetry={() => sync.refetch()}
				skeleton={<SkeletonList className="h-6" count={4} />}
			>
				{view ? (
					<>
						<div className="flex flex-wrap items-center gap-3 text-sm">
							<span className="text-muted-foreground">Trust</span>
							<TrustSelect
								onSaved={refresh}
								serverId={serverId}
								trust={view.trust}
							/>
							<span className="text-muted-foreground">
								<Num value={view.openSessions} /> open sessions
							</span>
							<SuspensionStatus
								onSaved={refresh}
								serverId={serverId}
								suspendedAt={view.suspendedAt}
								suspendReason={view.suspendReason}
							/>
						</div>
						<Stats title="Last hour" values={view.lastHour} />
						<Stats
							limits={view.budgets.limits}
							title="Budget used this hour"
							values={view.budgets.usedThisHour}
						/>
						<InstallsTable installs={view.installs} />
						{view.alerts.length > 0 ? (
							<ul className="space-y-1 text-sm">
								{view.alerts.map((a) => (
									<li className="flex gap-2" key={a.id}>
										<Badge variant="outline">{a.kind}</Badge>
										<span>{a.message}</span>
										<span className="text-muted-foreground text-xs">
											<RelativeTime date={a.createdAt} />
										</span>
									</li>
								))}
							</ul>
						) : null}
					</>
				) : null}
			</QueryState>
		</PanelCard>
	);
}

/** Counters as badges ("key: n"), or "key: n / limit" when limits are given. */
function Stats({
	title,
	values,
	limits,
}: {
	title: string;
	values: Record<string, number>;
	limits?: Record<string, number>;
}) {
	const keys = Object.keys(limits ?? values).sort();
	if (keys.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1">
			<p className="font-medium text-xs">{title}</p>
			<div className="flex flex-wrap gap-2">
				{keys.map((k) => (
					<Badge className="font-mono" key={k} variant="outline">
						{k}: <Num value={values[k] ?? 0} />
						{limits ? ` / ${formatNumber(limits[k] ?? 0)}` : ""}
					</Badge>
				))}
			</div>
		</div>
	);
}
