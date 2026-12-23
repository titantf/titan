"use client";

import type { BotPayoutList } from "@hype/contracts/bot-exchange";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { PauseCircleIcon } from "lucide-react";

import { QueryError } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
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
const HERE = "/admin/commerce/key-payments?tab=payouts";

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
	});
	const act = async (id: string, action: "approve" | "take-back") => {
		const scope = `${action}:${id}`;
		try {
			await api.post(
				`/api/tradebot/admin/payouts/${id}/${action}`,
				{},
				{ idempotencyKey: attempts.keyFor(scope) }
			);
			attempts.done(scope);
		} catch (e) {
			attempts.settle(scope, e);
			throw e;
		}
	};
	const approve = useAdminMutation(
		(id: string) => act(id, "approve"),
		"Handed to the trade bot",
		nothing
	);
	const takeBack = useAdminMutation(
		(id: string) => act(id, "take-back"),
		"Taken back from the trade bot",
		nothing
	);

	if (isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	if (!data) {
		return <QueryError error={error} onRetry={() => refetch()} />;
	}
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
					<AlertTitle>The bot does not send metal yet</AlertTitle>
					<AlertDescription>
						Sending is switched off and cannot start before{" "}
						{formatDateTime(data.notBefore)}. Deliver withdrawals by hand from
						the orders page, as before.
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
			<AdminTable
				columns={COLUMNS}
				empty="No open withdrawals."
				rows={data.items.map((row) => (
					<PayoutRow
						busy={busy}
						enabled={data.enabled}
						key={row.id}
						onApprove={() => approve.mutate(row.id)}
						onTakeBack={() => takeBack.mutate(row.id)}
						row={row}
					/>
				))}
			/>
		</div>
	);
}
