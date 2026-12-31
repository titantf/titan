"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useQuery } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { CurrencyAmount } from "@/components/core/currency-amount";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { ViewerDate } from "@/components/core/viewer-date";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { countLabel } from "@/lib/format";
import { FULL_SIGN_IN_LINE, needsFullSignIn } from "@/lib/full-sign-in";
import { toast } from "@/lib/toast";

import { BillingCardPayments } from "./billing-card-payments";
import { BillingSection } from "./billing-section";
import { giftCardStatus } from "./checkout-text";
import { SAMPLE_BILLING } from "./commerce-sample";
import { billingAction, formatUsd, subscriptionText } from "./format";
import { OrderStatusBadge } from "./item-visuals";
import type { BillingHistory } from "./types";

const PORTAL_FAILED = "Couldn't open the payment page. Please try again.";

async function openPortal() {
	try {
		const { error } = await authClient.customer.portal();
		if (error) {
			toast.error(needsFullSignIn(error) ? FULL_SIGN_IN_LINE : PORTAL_FAILED);
		}
	} catch {
		// Without a connection the auth client throws instead of answering.
		toast.error(PORTAL_FAILED);
	}
}

/** external/accounts payments.php: payment history across all sources. */
export function BillingView({ initial }: { initial: BillingHistory | null }) {
	const { data, error, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<BillingHistory>("/api/commerce/billing"),
		queryKey: ["commerce", "billing"],
	});

	const action = billingAction(data);
	const zone = useShownZone();

	return (
		<PageContainer>
			<PurchasesNav />
			<PageHeader
				actions={
					action === "plus" ? (
						<Button
							nativeButton={false}
							render={<Link href="/plus" />}
							variant="outline"
						>
							Get Titan+
						</Button>
					) : (
						<Button onClick={openPortal} variant="outline">
							<ExternalLinkIcon />
							{action === "subscription" ? "Manage or cancel" : "Card receipts"}
						</Button>
					)
				}
				description="Your Titan+, exchange and card payments."
				title="Billing"
			/>
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't load your payments"
				label="Loading your payments"
				onRetry={() => refetch()}
				sample={SAMPLE_BILLING}
			>
				{(billing) => (
					<div className="space-y-8">
						{billing.subscription ? (
							<BillingSection empty="" title="Titan+ by card">
								<p className="p-3 text-sm">
									{subscriptionText(billing.subscription, zone)}
								</p>
							</BillingSection>
						) : null}
						<BillingSection
							empty="You haven't subscribed to Titan+ before."
							title="Titan+"
						>
							{billing.donations.length ? (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>#</TableHead>
											<TableHead>Bill for</TableHead>
											<TableHead>Date</TableHead>
											<TableHead className="text-right">Total</TableHead>
											<TableHead className="text-right">Status</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{billing.donations.map((d) => (
											<TableRow key={d.id}>
												<TableCell className="text-xs tabular-nums">
													{d.invoice ?? d.id.slice(-6)}
												</TableCell>
												<TableCell>
													Titan+
													{d.months
														? ` · ${countLabel(d.months, "month")}`
														: ""}
												</TableCell>
												<TableCell>
													{d.date ? (
														<ViewerDate at={d.date} />
													) : (
														<Tooltip>
															<TooltipTrigger render={<span>—</span>} />
															<TooltipContent>
																We did not store records of payment dates at
																this time
															</TooltipContent>
														</Tooltip>
													)}
												</TableCell>
												<TableCell className="text-right tabular-nums">
													{d.amountCents > 0
														? formatUsd(d.amountCents, d.currency)
														: "—"}
												</TableCell>
												<TableCell className="text-right">
													{d.amountCents > 0 ? (
														<Badge>Paid</Badge>
													) : (
														<Badge variant="secondary">Free</Badge>
													)}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : null}
						</BillingSection>
						<BillingSection
							empty="You haven't bought any gems yet."
							title="Gems"
						>
							{billing.gems.length ? (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>#</TableHead>
											<TableHead>Bill for</TableHead>
											<TableHead>Date</TableHead>
											<TableHead className="text-right">Gems</TableHead>
											<TableHead className="text-right">Status</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{billing.gems.map((o) => (
											<TableRow key={o.id}>
												<TableCell className="text-xs tabular-nums">
													{o.invoice ?? o.id.slice(-6)}
												</TableCell>
												<TableCell>Buy Gems</TableCell>
												<TableCell>
													<ViewerDate at={o.date} />
												</TableCell>
												<TableCell className="text-right tabular-nums">
													<CurrencyAmount amount={o.amount} currency="gems" />
												</TableCell>
												<TableCell className="text-right">
													{o.status === "delivered" ? (
														<Badge>Paid</Badge>
													) : (
														<OrderStatusBadge status={o.status} />
													)}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : null}
						</BillingSection>
						<BillingCardPayments
							payments={billing.payments}
							waiting={billing.waitingCheckouts}
						/>
						{billing.giftcards.length ? (
							<BillingSection empty="" title="Gift cards">
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Code</TableHead>
											<TableHead>Value</TableHead>
											<TableHead>Bought</TableHead>
											<TableHead className="text-right">Status</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{billing.giftcards.map((g) => {
											const status = giftCardStatus(g);
											return (
												<TableRow key={g.id}>
													<TableCell>
														<CopyCode code={g.code} />
													</TableCell>
													<TableCell>
														<CurrencyAmount
															amount={g.creditsCents}
															currency="credits"
														/>
													</TableCell>
													<TableCell>
														<ViewerDate at={g.createdAt} />
													</TableCell>
													<TableCell className="text-right">
														<Badge variant={status.variant}>
															{status.label}
														</Badge>
													</TableCell>
												</TableRow>
											);
										})}
									</TableBody>
								</Table>
							</BillingSection>
						) : null}
						<BillingSection empty="" title="Sponsored servers">
							<p className="p-3 text-muted-foreground text-sm">
								Sponsored server invoices are listed on the{" "}
								<Link className="underline" href="/servers/sponsored">
									Sponsored servers
								</Link>{" "}
								page.
							</p>
						</BillingSection>
					</div>
				)}
			</QueryView>
		</PageContainer>
	);
}

/** A gift card code that copies itself; its icon turns into a tick. */
function CopyCode({ code }: { code: string }) {
	const { copied, copy } = useCopied();
	return (
		<button
			aria-label={copied ? `${code}, copied` : `Copy code ${code}`}
			className="inline-flex items-center gap-1.5 text-xs tabular-nums hover:underline"
			onClick={async () => {
				if (await copy(code)) {
					toast.success("Code copied");
				} else {
					toast.error("Could not copy");
				}
			}}
			type="button"
		>
			{code}
			<CopyCheckIcon className="size-3" copied={copied} />
		</button>
	);
}
