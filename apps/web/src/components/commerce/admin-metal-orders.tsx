"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import type { MetalQueueRow } from "./exchange/types";
import { toastError } from "./use-api-error";

const KEY = ["commerce", "admin", "metal-orders"] as const;

/** Layout only, never shown: a few orders waiting, as on a usual day. */
const SAMPLE_QUEUE: { items: MetalQueueRow[] } = {
	items: Array.from({ length: 3 }, (_, n) => ({
		amount: 1200,
		createdAt: "2026-01-01T00:00:00.000Z",
		expiresAt: "2026-01-01T00:00:00.000Z",
		id: `sample-${n}`,
		note: "",
		refined: 12,
		state: "waiting",
		user: {
			avatar: "",
			id: `sample-user-${n}`,
			name: "Player name",
			steamId: "76561197960265728",
			tradeUrl: "https://steamcommunity.com/tradeoffer/new/",
		},
		want: "gems",
	})),
};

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
		onSuccess: async () => {
			toast.success(`Order of ${order.user.name} rejected. Nothing credited.`);
			await done();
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
				{payout(order)}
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
						confirmLabel={`Credit ${payout(order)}`}
						description={`Only confirm after you have seen ${formatNumber(order.refined)} Refined Metal from this Steam account arrive in the site's trade inventory. ${payout(order)} are added to ${order.user.name}'s account at once and the action is logged.`}
						disabled={busy}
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
					onConfirm={(reason) => reject.mutate(reason)}
					title={`Reject the order of ${order.user.name}?`}
					trigger={<Button disabled={busy} size="sm" variant="outline" />}
				>
					Reject
				</ReasonDialog>
			</div>
		</li>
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
				empty={
					<p className="rounded-lg bg-tint px-3 py-3 text-muted-foreground text-sm">
						No metal order is waiting.
					</p>
				}
				error={error}
				errorTitle="Couldn't load metal orders"
				isEmpty={(queue) => queue.items.length === 0}
				label="Loading metal orders"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_QUEUE}
			>
				{(queue) => (
					<ul>
						{queue.items.map((order) => (
							<QueueRow isRoot={isRoot} key={order.id} order={order} />
						))}
					</ul>
				)}
			</QueryView>
		</section>
	);
}
