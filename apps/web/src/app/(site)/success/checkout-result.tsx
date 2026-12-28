"use client";

import type { CheckoutStatus } from "@hype/contracts/commerce";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import {
	CHECKOUT_TEXT,
	type CheckoutView,
	checkoutDescription,
} from "@/components/commerce/checkout-text";
import { PageHeader } from "@/components/site/page-header";
import { ApiError, api } from "@/lib/api-client";
import { calmer } from "@/lib/calm-poll";
import { pollInterval } from "@/lib/query-policy";
import { SuccessMoment } from "./success-moment";

/** The payment normally arrives within seconds; after two minutes, ask less. */
const POLL_MS = 4000;
const SLOW_POLL_MS = 15_000;
const FAST_POLLS = 30;
const TOO_MANY_REQUESTS = 429;

/** Signed out or not this player's checkout: asking again changes nothing. */
const isFinal = (error: unknown) =>
	error instanceof ApiError &&
	error.status < 500 &&
	error.status !== TOO_MANY_REQUESTS;

function viewOf(
	checkoutId: string | undefined,
	data: CheckoutStatus | undefined,
	error: unknown
): CheckoutView {
	if (!checkoutId || (isFinal(error) && !data)) {
		return "unknown";
	}
	return data?.state ?? "waiting";
}

/** /success: where this checkout stands, updated until it is settled. */
export function CheckoutResult({
	checkoutId,
	initial,
}: {
	checkoutId?: string;
	initial: CheckoutStatus | null;
}) {
	const { data, error } = useQuery({
		enabled: Boolean(checkoutId),
		initialData: initial ?? undefined,
		queryFn: () =>
			api.get<CheckoutStatus>(
				`/api/commerce/checkouts/${encodeURIComponent(checkoutId ?? "")}`
			),
		queryKey: ["commerce", "checkout", checkoutId],
		refetchInterval: ({ state }) => {
			const settled = state.data && state.data.state !== "waiting";
			if (settled || isFinal(state.error)) {
				return false;
			}
			const base = state.dataUpdateCount < FAST_POLLS ? POLL_MS : SLOW_POLL_MS;
			return pollInterval(calmer(base), state);
		},
	});
	const view = viewOf(checkoutId, data, error);
	const { title } = CHECKOUT_TEXT[view];
	const received = view === "delivered" || view === "paid";
	const announced = view === "unknown" ? null : title;

	return (
		<>
			<PageHeader
				actions={
					<>
						{view === "failed" ? (
							<Button
								nativeButton={false}
								render={<Link href="/tickets/new" />}
								variant="outline"
							>
								Open a ticket
							</Button>
						) : (
							<Button
								nativeButton={false}
								render={<Link href="/plus" />}
								variant="outline"
							>
								Titan+
							</Button>
						)}
						<Button nativeButton={false} render={<Link href="/billing" />}>
							View billing
						</Button>
					</>
				}
				badge={view === "waiting" ? <Spinner aria-hidden="true" /> : undefined}
				description={checkoutDescription(view, data?.friend)}
				title={
					received ? (
						<SuccessMoment checkoutId={checkoutId}>{title}</SuccessMoment>
					) : (
						title
					)
				}
			/>
			{/* Read out when the state changes while the page is open. */}
			<p className="sr-only" role="status">
				{announced}
			</p>
			{checkoutId ? (
				<p className="break-all text-muted-foreground text-xs">
					Checkout reference {checkoutId}
				</p>
			) : null}
		</>
	);
}
