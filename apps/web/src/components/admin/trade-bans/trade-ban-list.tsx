"use client";

import {
	TRADE_BAN_LISTS,
	type TradeBanList as TradeBanListKey,
	type TradeBanListResponse,
} from "@hype/contracts/trade-bans";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { HandshakeIcon } from "lucide-react";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { TradeBanDetails } from "./trade-ban-details";

const LISTS = [
	{ label: "Appeals", value: "appeals" },
	{ label: "In force", value: "active" },
	{ label: "Ended", value: "ended" },
] as const;

const EMPTY: Record<TradeBanListKey, { hint: string; title: string }> = {
	active: {
		hint: "Give one on a player's page.",
		title: "Nobody has a trade ban",
	},
	appeals: {
		hint: "Appeals from players with a trade ban show up here.",
		title: "No appeals to answer",
	},
	ended: {
		hint: "Trade bans that ran out or were lifted show up here.",
		title: "No ended trade bans",
	},
};

/** Address-bar filter (`?list`); the default stays out of it. */
const DEFAULTS = { list: "appeals" };
const TRADE_BANS_KEY = ["admin", "trade-bans"] as const;

/** Every trade ban for staff: appeals to answer first, then the rest. */
export function TradeBanList() {
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const list = TRADE_BAN_LISTS.find((l) => l === filters.list) ?? "appeals";
	const query = useInfiniteQuery({
		getNextPageParam: (last: TradeBanListResponse) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		// The rows stay while the list changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<TradeBanListResponse>("/api/admin/trade-bans", {
				cursor: pageParam,
				list,
			}),
		queryKey: [...TRADE_BANS_KEY, list],
	});
	const onDone = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: TRADE_BANS_KEY }),
			queryClient.invalidateQueries({ queryKey: STAFF_QUEUES_KEY }),
		]);
	const items = query.data?.pages.flatMap((p) => p.items) ?? [];
	return (
		<div className="space-y-3">
			<FilterBar>
				<FilterChips
					label="Trade bans"
					onChange={(next) => setFilters({ list: next })}
					options={LISTS}
					value={list}
				/>
			</FilterBar>
			<QueryState
				empty={<EmptyState icon={HandshakeIcon} {...EMPTY[list]} />}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={
					query.isPending || (query.isPlaceholderData && items.length === 0)
				}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-28" count={3} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{items.map((ban) => (
						<li key={ban.id}>
							<Panel className="space-y-3">
								<Person
									avatar={ban.player.avatar}
									id={ban.player.id}
									name={ban.player.name}
									steamId={ban.player.steamId}
									sub={ban.player.steamId}
								/>
								<TradeBanDetails ban={ban} onDone={onDone} />
							</Panel>
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="trade bans"
				query={query}
				skeletonClassName="h-28 rounded-xl"
			/>
		</div>
	);
}
