"use client";

import {
	IP_BAN_SORTS,
	IP_BAN_SOURCE_TEXT,
	IP_BAN_STATUSES,
	type IpBanListResponse,
	type IpBanRow,
	type IpBanSort,
} from "@hype/contracts/ip-bans";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { ShieldBanIcon } from "lucide-react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDate } from "@/lib/utc";

export const IP_BANS_KEY = ["admin", "ip-bans"] as const;

const FILTERS = [
	{ label: "Active", value: "active" },
	{ label: "Ended", value: "ended" },
] as const;

const SORTS: { label: string; value: IpBanSort }[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
];

/** Address-bar filters (`?q&status&sort`); defaults stay out of it. */
const DEFAULTS = { q: "", sort: "newest", status: "active" };

const pick = <T extends string>(value: string, values: readonly T[], or: T) =>
	values.find((v) => v === value) ?? or;

/** IP bans in force, or the ones that ended in the last 30 days. */
export function IpBanList({
	isAdmin,
	viewerId,
}: {
	isAdmin: boolean;
	viewerId: string;
}) {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const status = pick(filters.status, IP_BAN_STATUSES, "active");
	const sort = pick(filters.sort, IP_BAN_SORTS, "newest");
	// The website searches every IP ban, not only the pages loaded.
	const q = filters.q.trim();
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const query = useInfiniteQuery({
		getNextPageParam: (last: IpBanListResponse) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		// The rows stay while the filters change, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<IpBanListResponse>("/api/admin/ip-bans", {
				cursor: pageParam,
				q: q || undefined,
				sort: sort === "newest" ? undefined : sort,
				status,
			}),
		queryKey: [...IP_BANS_KEY, status, q, sort],
	});
	const items = query.data?.pages.flatMap((p) => p.items) ?? [];
	const emptyTitle =
		status === "active" ? "No active IP bans" : "No IP bans ended lately";
	return (
		<div className="space-y-3">
			<FilterBar>
				<SearchField
					label="Search IP bans"
					onChange={setSearch}
					placeholder={
						isAdmin
							? "Start of an address, SteamID, name or reason"
							: "SteamID, name or reason"
					}
					value={search}
				/>
				<FilterChips
					label="IP bans"
					onChange={(next) => setFilters({ status: next })}
					options={FILTERS}
					value={status}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={SORTS}
					value={sort}
				/>
			</FilterBar>
			<QueryState
				empty={
					<EmptyState
						hint={
							status === "active"
								? "Addresses banned by staff or the anti-cheat show up here."
								: "An ended IP ban is deleted after 30 days."
						}
						icon={ShieldBanIcon}
						title={q ? "No IP ban matches" : emptyTitle}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={
					query.isPending || (query.isPlaceholderData && items.length === 0)
				}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-28" count={3} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{items.map((row) => (
						<li key={row.id}>
							<IpBanCard
								canLift={
									row.active && (isAdmin || row.issuedBy?.id === viewerId)
								}
								row={row}
							/>
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="IP bans"
				query={query}
				skeletonClassName="h-28 rounded-xl"
			/>
		</div>
	);
}

function endText(row: IpBanRow): string {
	if (row.liftedAt) {
		return `Lifted by ${row.liftedBy?.name ?? "staff"} on ${formatViewerDate(row.liftedAt)}`;
	}
	if (!row.active) {
		return row.player ? "Ended with the player's ban" : "Ran out";
	}
	return row.expiresAt
		? `Until ${formatViewerDate(row.expiresAt)}`
		: "Permanent";
}

function IpBanCard({ row, canLift }: { row: IpBanRow; canLift: boolean }) {
	const issuer = row.issuedBy?.name ?? "StAC, the anti-cheat";
	return (
		<Panel className="flex flex-wrap items-start justify-between gap-4">
			<div className="grid min-w-0 gap-3">
				<div className="flex flex-wrap items-center gap-2">
					{row.ip ? (
						<span className="font-mono font-semibold text-sm">{row.ip}</span>
					) : (
						<span className="font-semibold text-sm">Address hidden</span>
					)}
					<StatusPill tone={row.source === "stac" ? "accent" : "neutral"}>
						{IP_BAN_SOURCE_TEXT[row.source]}
					</StatusPill>
					<StatusPill tone={row.active ? "bad" : "neutral"}>
						{endText(row)}
					</StatusPill>
				</div>
				{row.player ? (
					<Person
						avatar={row.player.person?.avatar}
						id={row.player.person?.id}
						name={row.player.person?.name ?? "No account on the website"}
						steamId={row.player.steamId}
						sub={row.player.steamId}
					/>
				) : (
					<p className="text-muted-foreground text-sm">
						Address only, no account banned
					</p>
				)}
				<p className="text-sm">{row.reason || "No reason given"}</p>
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
					<span>
						By {issuer}
						{row.serverName ? ` on ${row.serverName}` : ""}
					</span>
					<RelativeTime date={row.createdAt} withTitle />
				</div>
			</div>
			{canLift ? <LiftButton row={row} /> : null}
		</Panel>
	);
}

function LiftButton({ row }: { row: IpBanRow }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const lift = useMutation({
		mutationFn: (body: { reason: string }) =>
			api.post(`/api/admin/ip-bans/${row.id}/lift`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: () => {
			attempt.reset();
			changeLists<IpBanRow>(
				queryClient,
				[...IP_BANS_KEY, "active"],
				({ id }) => id === row.id,
				() => null
			);
			queryClient.invalidateQueries({ queryKey: IP_BANS_KEY });
			toast.success("IP ban lifted. Game servers follow within 5 minutes.");
		},
	});
	return (
		<ReasonDialog
			confirmLabel="Lift IP ban"
			description={
				row.player
					? "The address may join again. The player's account stays banned: lift that ban on their page, which frees the address too."
					: "The address may join again."
			}
			onConfirm={(reason) => lift.mutateAsync({ reason })}
			title="Lift this IP ban?"
			trigger={
				<Button
					busy={lift.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					size="sm"
					variant="secondary"
				/>
			}
		>
			Lift
		</ReasonDialog>
	);
}
