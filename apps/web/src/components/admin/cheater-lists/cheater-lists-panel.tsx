"use client";

import type { PlayerCheaterListsResponse } from "@hype/contracts/cheater-lists";
import { useQuery } from "@tanstack/react-query";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { ListLink, listYear } from "./list-link";

function answer(listed: boolean | null): { text: string; tone: Tone } {
	if (listed === null) {
		return { text: "Can't be read now", tone: "neutral" };
	}
	return listed
		? { text: "On this list", tone: "wait" }
		: { text: "Not on it", tone: "neutral" };
}

/** What the public cheater lists (#2907) say, on the player's staff page. */
export function CheaterListsPanel({ userId }: { userId: string }) {
	const query = useQuery({
		queryFn: () =>
			api.get<PlayerCheaterListsResponse>(
				`/api/admin/users/${userId}/cheater-lists`
			),
		queryKey: ["admin", "user", userId, "cheater-lists"],
	});
	return (
		<Panel flush>
			<PanelTitle
				className="p-4 md:px-5"
				hint="A hint, not proof. Watch them play before you act."
				title="Public cheater lists"
			/>
			<QueryState
				empty={null}
				error={firstLoadError(query)}
				isEmpty={false}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={
					<div className="px-2 pb-2 md:px-3 md:pb-3">
						<SkeletonList className="h-12" count={2} />
					</div>
				}
			>
				<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
					{query.data?.lists.map(({ id, listed }) => {
						const { text, tone } = answer(listed);
						return (
							<li
								className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-tint p-3 text-sm"
								key={id}
							>
								<span>
									<ListLink id={id} />{" "}
									<span className="text-muted-foreground">
										last updated {listYear(id)}
									</span>
								</span>
								<StatusPill tone={tone}>{text}</StatusPill>
							</li>
						);
					})}
				</ul>
			</QueryState>
		</Panel>
	);
}
