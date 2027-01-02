"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import {
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { changeLists } from "@/lib/instant-save";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import type { MetalQueueRow } from "./exchange/types";
import {
	choiceOf,
	filterMetalOrders,
	METAL_SORTS,
	METAL_WANTS,
	showsMetalTools,
} from "./metal-filters";
import { toastError } from "./use-api-error";

const KEY = ["commerce", "admin", "metal-orders"] as const;

/** Layout only: the queue is empty most of the time. */
const SAMPLE_QUEUE: { items: MetalQueueRow[] } = { items: [] };

/** An empty queue. It is the placeholder too, so the orders below stay put. */
const NOTHING_WAITS = (
	<p className="rounded-lg bg-tint px-3 py-3 text-muted-foreground text-sm">
		No metal order is waiting.
	</p>
);

const payout = (order: MetalQueueRow) =>
	order.want === "credits"
		? formatCredits(order.amount, { unit: true })
		: countLabel(order.amount, "gem");

function QueueRow({
	order,
	isRoot,
}: {
	order: MetalQueueRow;
	isRoot: boolean;
}) {
	const queryClient = useQueryClient();
	const done = () => queryClient.invalidateQueries({ queryKey: KEY });
	const confirm = useMutation({
		mutationFn: () =>
			api.post(`/api/commerce/admin/metal-orders/${order.id}/confirm`),
		onError: async (e) => {
			toastError(e);
			await done();
		},
		onSuccess: async () => {
			toast.success(
				`Confirmed: ${payout(order)} credited to ${order.user.name}`
			);
			await done();
		},
	});
	const reject = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/commerce/admin/metal-orders/${order.id}/reject`, {
				reason,
			}),
		onError: async (e) => {
			toastError(e);
			await done();
		},
		onSuccess: () => {
			toast.success(`Order of ${order.user.name} rejected. Nothing credited.`);
			// It leaves the queue now: nobody can confirm it while the list loads.
			changeLists<MetalQueueRow>(
				queryClient,
				KEY,
				({ id }) => id === order.id,
				() => null
			);
			done();
		},
	});
	const busy = confirm.isPending || reject.isPending;
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg px-2.5 py-2.5 hover:bg-tint">
			<div className="min-w-0 flex-1 basis-64">
				<p className="font-medium text-sm">
					<Link
						className="underline-offset-4 hover:underline"
						href={`/u/${order.user.steamId}` as Route}
						prefetch={false}
					>
						{order.user.name}
					</Link>{" "}
					says they sent{" "}
					<span className="tabular-nums">
						<Num value={order.refined} /> Refined Metal
					</span>
				</p>
				<p className="text-muted-foreground text-xs tabular-nums">
					Steam ID {order.user.steamId}. Placed{" "}
					<RelativeTime date={order.createdAt} withTitle />, closes by itself{" "}
					<RelativeTime date={order.expiresAt} withTitle />.
				</p>
			</div>
			<p className="shrink-0 font-display font-extrabold text-lg uppercase tabular-nums">
				<CurrencyAmount amount={order.amount} currency={order.want} />
			</p>
			<div className="flex shrink-0 flex-wrap items-center gap-1.5">
				{order.user.tradeUrl ? (
					<Button
						nativeButton={false}
						render={
							<a
								href={order.user.tradeUrl}
								rel="noopener noreferrer"
								target="_blank"
							/>
						}
						size="sm"
						variant="ghost"
					>
						Steam
						<ExternalLinkIcon />
					</Button>
				) : null}
				{isRoot ? (
					<ConfirmButton
						busy={busy}
						confirmLabel={`Credit ${payout(order)}`}
						description={
							<>
								Only confirm after you have seen {formatNumber(order.refined)}{" "}
								Refined Metal from this Steam account arrive in the site's trade
								inventory.{" "}
								<CurrencyAmount amount={order.amount} currency={order.want} />{" "}
								are added to {order.user.name}'s account at once and the action
								is logged.
							</>
						}
						onConfirm={() => confirm.mutate()}
						title={`Confirm the trade of ${order.user.name}?`}
						variant="default"
					>
						Confirm
					</ConfirmButton>
				) : null}
				<ReasonDialog
					confirmLabel="Reject order"
					description="The order is closed and nothing is credited. The player is told the reason."
					destructive
					onConfirm={(reason) => reject.mutateAsync(reason)}
					title={`Reject the order of ${order.user.name}?`}
					trigger={<Button busy={busy} size="sm" variant="outline" />}
				>
					Reject
				</ReasonDialog>
			</div>
		</li>
	);
}

/** Address bar keys of the metal queue ("m": the delivery queue below shares the page). */
const METAL_DEFAULTS = { mq: "", msort: "closing", mwant: "all" };

/** The waiting orders; search, payout chips and order once they are of use. */
function MetalList({
	isRoot,
	orders,
}: {
	isRoot: boolean;
	orders: MetalQueueRow[];
}) {
	const [raw, set, memory] = useUrlFilters(METAL_DEFAULTS);
	const filter = {
		q: raw.mq,
		sort: choiceOf(METAL_SORTS, raw.msort),
		want: choiceOf(METAL_WANTS, raw.mwant),
	};
	const [text, setText] = useSearchText(filter.q, (mq) => set({ mq }));
	const rows = filterMetalOrders(orders, filter);
	useNothingHidden(memory, rows.length === 0);
	return (
		<div className="space-y-2">
			{showsMetalTools(orders.length, filter) ? (
				<>
					<FilterBar>
						<SearchField
							label="Search metal orders"
							onChange={setText}
							placeholder="Name, SteamID or link"
							value={text}
						/>
						<SortSelect
							onChange={(msort) => set({ msort })}
							options={METAL_SORTS}
							value={filter.sort}
						/>
					</FilterBar>
					<FilterChips
						label="Payout"
						onChange={(mwant) => set({ mwant })}
						options={METAL_WANTS}
						value={filter.want}
					/>
				</>
			) : null}
			{rows.length > 0 ? (
				<ul>
					{rows.map((order) => (
						<QueueRow isRoot={isRoot} key={order.id} order={order} />
					))}
				</ul>
			) : (
				<p className="rounded-lg bg-tint px-3 py-3 text-muted-foreground text-sm">
					No metal order matches. Try another player or payout.
				</p>
			)}
		</div>
	);
}

/**
 * Metal orders waiting for a confirmation: a player said they sent Refined
 * Metal by Steam trade. Confirming credits the gems or credits (root, like
 * "Add gems"); rejecting closes the order with a reason (admin).
 */
export function AdminMetalOrders({ isRoot }: { isRoot: boolean }) {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: MetalQueueRow[] }>("/api/commerce/admin/metal-orders"),
		queryKey: KEY,
		refetchInterval: livePoll(20_000),
		retry: false,
	});
	return (
		<section
			aria-labelledby="metal-orders-heading"
			className="mb-6 rounded-xl bg-card p-4"
		>
			<h2
				className="font-display font-extrabold text-xl uppercase"
				id="metal-orders-heading"
			>
				Metal orders to confirm
			</h2>
			<p className="mb-3 max-w-prose text-muted-foreground text-sm">
				Players who said they sent Refined Metal for gems or credits. Nothing
				was credited yet.{" "}
				{isRoot
					? "Check the Steam trade, then confirm or reject."
					: "You can reject an order with a reason. Confirming credits gems or credits, so it needs root."}
			</p>
			<QueryView
				data={data}
				empty={NOTHING_WAITS}
				error={error}
				errorTitle="Couldn't load metal orders"
				isEmpty={(queue) => queue.items.length === 0}
				label="Loading metal orders"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_QUEUE}
			>
				{(queue, isSample) =>
					isSample ? (
						NOTHING_WAITS
					) : (
						<MetalList isRoot={isRoot} orders={queue.items} />
					)
				}
			</QueryView>
		</section>
	);
}
