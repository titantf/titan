"use client";

import type { TradeBansResponse } from "@hype/contracts/trade-bans";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { TradeBanDetails } from "./trade-ban-details";
import { TradeBanDialog } from "./trade-ban-dialog";
import { refreshTradeBans } from "./trade-ban-refresh";

/** The player's trade bans (#1695) on their staff page, and giving one. */
export function TradeBanPanel({
	name,
	userId,
}: {
	name: string;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryFn: () =>
			api.get<TradeBansResponse>(`/api/admin/users/${userId}/trade-bans`),
		queryKey: ["admin", "user", userId, "trade-bans"],
	});
	const onDone = () => refreshTradeBans(queryClient, userId);
	const { data } = query;
	return (
		<Panel flush>
			<PanelTitle
				actions={
					data?.canGive ? (
						<TradeBanDialog name={name} onDone={onDone} userId={userId} />
					) : null
				}
				className="p-4 md:px-5"
				hint="They can still play, but not trade with anyone."
				title="Trade bans"
			/>
			<QueryState
				empty={
					<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
						No trade bans.
					</p>
				}
				error={firstLoadError(query)}
				isEmpty={data?.items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={
					<div className="px-2 pb-2 md:px-3 md:pb-3">
						<SkeletonList className="h-16" count={1} />
					</div>
				}
			>
				<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
					{data?.items.map((ban) => (
						<li className="rounded-lg bg-tint p-3" key={ban.id}>
							<TradeBanDetails ban={ban} onDone={onDone} />
						</li>
					))}
				</ul>
			</QueryState>
		</Panel>
	);
}
