"use client";

import type {
	RewardTicketRedeemResult,
	RewardTicketSummary,
} from "@hype/contracts/reward-tickets";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { toastError } from "@/components/commerce/use-api-error";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { SectionTitle } from "@/components/site/section-title";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel, formatDate } from "@/lib/format";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { TicketEntries, ticketEntriesKey } from "./ticket-entries";

const SUMMARY_KEY = ["commerce", "tickets"] as const;
const ENTRIES = "/api/commerce/tickets/entries";

const days = (n: number) => countLabel(n, "day");
const tickets = (n: number) => countLabel(n, "ticket");

function Header() {
	return (
		<PageHeader
			actions={
				<>
					<Button
						nativeButton={false}
						render={<Link href="/bank" />}
						variant="outline"
					>
						Bank
					</Button>
					<Button
						nativeButton={false}
						render={<Link href="/bank/history" />}
						variant="outline"
					>
						Ledger
					</Button>
				</>
			}
			description="Earn tickets when staff approve your reports and accept your workshop items, then trade them for Titan+ time."
			title="Reward tickets"
		/>
	);
}

function Stat({ label, value }: { label: string; value: number }) {
	return (
		<div className="rounded-xl bg-card p-4">
			<p className="text-muted-foreground text-sm">{label}</p>
			<p className="mt-1 font-display font-extrabold text-3xl tabular-nums leading-none">
				<Num value={value} />
			</p>
		</div>
	);
}

function RedeemCard({ summary }: { summary: RewardTicketSummary }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const { redeemCost: cost, redeemDays } = summary.settings;
	const short = Math.max(cost - summary.balance, 0);
	const lifetime = summary.plusLifetime;
	let status = "You have lifetime Titan+, so there is nothing to redeem.";
	if (!lifetime) {
		status =
			short > 0
				? `You need ${tickets(short)} more.`
				: `You have ${tickets(summary.balance)}.`;
		if (summary.plusUntil) {
			status += ` Titan+ ends on ${formatDate(summary.plusUntil)}.`;
		}
	}
	const redeem = useMutation({
		mutationFn: () => {
			const body = { cost, days: redeemDays };
			return api.post<RewardTicketRedeemResult>(
				"/api/commerce/tickets/redeem",
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			if (error instanceof ApiError && error.code === "PRICE_CHANGED") {
				toast.error("The Titan+ price just changed. Check it and try again.");
				queryClient.invalidateQueries({ queryKey: SUMMARY_KEY });
				return;
			}
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			toast.success(
				res.plusUntil
					? `Redeemed. Your Titan+ now ends on ${formatDate(res.plusUntil)}.`
					: "Redeemed."
			);
			queryClient.invalidateQueries({ queryKey: SUMMARY_KEY });
			queryClient.invalidateQueries({ queryKey: ticketEntriesKey(ENTRIES) });
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
		},
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle>Redeem for Titan+</CardTitle>
				<CardDescription>
					{tickets(cost)} buy {days(redeemDays)} of Titan+. It adds to the
					Titan+ you already have. Tickets are only for Titan+ and never turn
					into gems or credits.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-wrap items-center gap-3">
				<ConfirmDialog
					confirmLabel={`Redeem ${tickets(cost)}`}
					description={`You will have ${tickets(summary.balance - cost)} left. This cannot be undone.`}
					onConfirm={() => redeem.mutate()}
					title={`Redeem ${tickets(cost)} for ${days(redeemDays)} of Titan+?`}
					trigger={
						<Button disabled={lifetime || short > 0 || redeem.isPending} />
					}
				>
					{redeem.isPending ? "Redeeming…" : `Redeem ${tickets(cost)}`}
				</ConfirmDialog>
				<p className="text-muted-foreground text-sm">{status}</p>
			</CardContent>
		</Card>
	);
}

const EARN: {
	href: Route;
	label: string;
	what: (s: RewardTicketSummary["settings"]) => string;
}[] = [
	{
		href: "/support/report?type=player" as Route,
		label: "Report a player or cheater",
		what: (s) => `${tickets(s.perReport)} when staff approve your report`,
	},
	{
		href: "/support/report?type=bug" as Route,
		label: "Report a bug",
		what: (s) => `${tickets(s.perReport)} when staff approve your report`,
	},
	{
		href: "/workshop/new" as Route,
		label: "Submit a workshop item",
		what: (s) => `${tickets(s.perWorkshop)} when staff accept it into the game`,
	},
];

function EarnCard({ summary }: { summary: RewardTicketSummary }) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>How to earn tickets</CardTitle>
				<CardDescription>
					Tickets come only from staff approvals. If an approval is reversed,
					its tickets are taken back.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className="divide-y divide-border">
					{EARN.map((way) => (
						<li
							className="flex flex-wrap items-center justify-between gap-2 py-2.5"
							key={way.label}
						>
							<div>
								<Link className="font-medium hover:underline" href={way.href}>
									{way.label}
								</Link>
								<p className="text-muted-foreground text-sm">
									{way.what(summary.settings)}
								</p>
							</div>
						</li>
					))}
				</ul>
			</CardContent>
		</Card>
	);
}

/** /bank/tickets: balance, Titan+ redemption, how to earn, history. */
export function TicketsView() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<RewardTicketSummary>("/api/commerce/tickets"),
		queryKey: SUMMARY_KEY,
	});
	if (error && !data) {
		return (
			<PageContainer>
				<Header />
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load your tickets"
				/>
			</PageContainer>
		);
	}
	if (isPending || !data) {
		return (
			<PageContainer>
				<Header />
				<Skeleton className="mb-4 h-24 w-full rounded-xl" />
				<Skeleton className="h-48 w-full rounded-xl" />
			</PageContainer>
		);
	}
	return (
		<PageContainer>
			<Header />
			<div className="grid grid-cols-3 gap-3">
				<Stat label="Balance" value={data.balance} />
				<Stat label="Earned" value={data.earned} />
				<Stat label="Redeemed" value={data.spent} />
			</div>
			<div className="mt-4 grid gap-4 lg:grid-cols-2">
				<RedeemCard summary={data} />
				<EarnCard summary={data} />
			</div>
			<section aria-labelledby="tickets-history" className="mt-8">
				<SectionTitle id="tickets-history">History</SectionTitle>
				<Card>
					<CardContent>
						<TicketEntries
							empty={
								<Empty>
									<EmptyHeader>
										<EmptyTitle>No tickets yet</EmptyTitle>
										<EmptyDescription>
											File a report or submit a workshop item. You earn tickets
											when staff approve it.
										</EmptyDescription>
									</EmptyHeader>
									<EmptyContent>
										<Button
											nativeButton={false}
											render={<Link href="/support/report" />}
											variant="outline"
										>
											File a report
										</Button>
									</EmptyContent>
								</Empty>
							}
							path={ENTRIES}
						/>
					</CardContent>
				</Card>
			</section>
		</PageContainer>
	);
}
