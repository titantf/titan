"use client";

import type { ShadowBansResponse } from "@hype/contracts/shadow-bans";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { ShadowBanDetails } from "./shadow-ban-details";
import { ShadowBanDialog } from "./shadow-ban-dialog";

/** The player's shadow bans (#261) on their staff page, and giving one. */
export function ShadowBanPanel({
	name,
	userId,
}: {
	name: string;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryFn: () =>
			api.get<ShadowBansResponse>(`/api/admin/users/${userId}/shadow-bans`),
		queryKey: ["admin", "user", userId, "shadow-bans"],
	});
	const onDone = () =>
		queryClient.invalidateQueries({ queryKey: ["admin", "user", userId] });
	const { data } = query;
	return (
		<Panel flush>
			<PanelTitle
				actions={
					data?.canGive ? (
						<ShadowBanDialog
							maxDays={data.maxDays}
							name={name}
							onDone={onDone}
							userId={userId}
						/>
					) : null
				}
				className="p-4 md:px-5"
				hint="They play on, but can't hurt anyone. Only staff know."
				title="Shadow bans"
			/>
			<QueryState
				empty={
					<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
						No shadow bans.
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
							<ShadowBanDetails ban={ban} onDone={onDone} />
						</li>
					))}
				</ul>
			</QueryState>
		</Panel>
	);
}
