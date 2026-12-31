"use client";

import type { BotPayoutList } from "@hype/contracts/bot-exchange";
import type { MetalLookup } from "@hype/contracts/withdrawal-requirements";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { PauseCircleIcon } from "lucide-react";

import { QueryError } from "@/components/site/query-state";
import { TRADE_BOT_PAGES } from "@/config/admin-tab-pages";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { itemsLabel } from "../panel/view";
import { ADMIN_KEY } from "./admin-rules";
import { type AdminColumn, AdminTable } from "./admin-table";
import { PayoutRow } from "./payout-row";
import { useAdminMutation } from "./use-admin-actions";

const COLUMNS: AdminColumn[] = [
	{ label: "Ordered" },
	{ label: "Player" },
	{ label: "Metal" },
	{ label: "Bot" },
	{ label: "Trade offer" },
	{ label: "" },
];

/** Where a new sign-in comes back to. */
const HERE = TRADE_BOT_PAGES.payouts.path;

const needsSignIn = (error: unknown) =>
	error instanceof ApiError && error.code === "REAUTH_REQUIRED";

const nothing = () => undefined;

/**
 * Gem withdrawals and what the bot did for them. While the bot does not send
 * (its switch is off, or the start date has not come) there is nothing to
 * press here: staff deliver from the orders page.
 */
export function PayoutsTab() {
	const attempts = useAttemptKeys();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<BotPayoutList>("/api/tradebot/admin/payouts"),
		queryKey: [...ADMIN_KEY, "payouts"],
		// The bot takes an approved one within a minute.
		refetchInterval: livePoll(20_000),
	});
	const act = async (
		id: string,
		action: "approve" | "take-back",
		body: MetalLookup = {}
	) => {
		const scope = `${action}:${id}`;
		try {
			await api.post(`/api/tradebot/admin/payouts/${id}/${action}`, body, {
				idempotencyKey: attempts.keyFor(scope, body),
			});
			attempts.done(scope);
		} catch (e) {
			attempts.settle(scope, e);
			throw e;
		}
	};
	const approve = useAdminMutation(
		({ id, lookup }: { id: string; lookup?: MetalLookup }) =>
			act(id, "approve", lookup),
		"Handed to the trade bot",
		nothing
	);
	const takeBack = useAdminMutation(
		(id: string) => act(id, "take-back"),
		"Taken back from the trade bot",
		nothing
	);
	const testAlert = useAdminMutation(
		(_: null, idempotencyKey) =>
			api.post(
				"/api/tradebot/admin/payouts/test-alert",
				{},
				{ idempotencyKey }
			),
		"Test alert sent to the staff channel",
		nothing
	);

	if (isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	if (!data) {
		return <QueryError error={error} onRetry={() => refetch()} />;
	}
	const start =
		Date.parse(data.notBefore) > Date.now()
			? ` and cannot start before ${formatDateTime(data.notBefore)}`
			: "";
	const busy = approve.isPending || takeBack.isPending;
	return (
		<div className="space-y-3">
			{data.enabled ? (
				<p className="text-muted-foreground text-sm">
					The bot sends up to {itemsLabel("refined", data.maxRefined)} per
					withdrawal, only after staff approve it here.
				</p>
			) : (
				<Alert>
					<PauseCircleIcon />
					<AlertTitle>The bot does not send anything yet</AlertTitle>
					<AlertDescription>
						Sending is switched off{start}. Deliver withdrawals by hand from the
						orders page, as before.
					</AlertDescription>
				</Alert>
			)}
			{needsSignIn(approve.error) ? (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-3 text-sm">
					<p>To approve a withdrawal, sign in with Steam again first.</p>
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl(HERE)} />}
						size="sm"
						variant="outline"
					>
						Sign in with Steam again
					</Button>
				</div>
			) : null}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-muted-foreground text-sm">
					Staff get a Discord message when a withdrawal waits for them.
				</p>
				<Button
					busy={testAlert.isPending}
					onClick={() => testAlert.mutate(null)}
					size="sm"
					variant="outline"
				>
					Send a test alert
				</Button>
			</div>
			<AdminTable
				columns={COLUMNS}
				empty="No open withdrawals."
				rows={data.items.map((row) => (
					<PayoutRow
						busy={busy}
						enabled={data.enabled}
						key={row.id}
						onApprove={(lookup) => approve.mutateAsync({ id: row.id, lookup })}
						onTakeBack={() => takeBack.mutate(row.id)}
						row={row}
					/>
				))}
			/>
		</div>
	);
}
