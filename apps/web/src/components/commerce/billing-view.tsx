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
import type { ReactNode } from "react";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { CurrencyAmount } from "@/components/core/currency-amount";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { FULL_SIGN_IN_LINE, needsFullSignIn } from "@/lib/full-sign-in";
import { toast } from "@/lib/toast";

import { SAMPLE_BILLING } from "./commerce-sample";
import { billingAction, formatUsd, subscriptionText } from "./format";
import type { BillingHistory } from "./types";

const date = (iso: string) =>
	new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium" });

/** external/accounts payments.php: payment history across all sources. */
export function BillingView({ initial }: { initial: BillingHistory | null }) {
	const { data, error, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<BillingHistory>("/api/commerce/billing"),
		queryKey: ["commerce", "billing"],
	});

	const action = billingAction(data);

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
						<Button
							onClick={async () => {
								const portal = await authClient.customer.portal();
								if (portal.error) {
									toast.error(
										needsFullSignIn(portal.error)
											? FULL_SIGN_IN_LINE
											: "Couldn't open the payment page. Please try again."
									);
								}
							}}
							variant="outline"
						>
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
							<Section empty="" title="Titan+ by card">
								<p className="p-3 text-sm">
									{subscriptionText(billing.subscription)}
								</p>
							</Section>
						) : null}
						<Section
							empty="You haven't subscribed to Titan+ before."
							title="Titan+"
						>
							{billing.donations.length ? (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>#</TableHead>
											<TableHead>Bill for</TableHead>
											<TableHead>Paid on</TableHead>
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
													Titan+{d.months ? ` · ${d.months} month(s)` : ""}
												</TableCell>
												<TableCell>
													{d.date ? (
														date(d.date)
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
													{formatUsd(d.amountCents, d.currency)}
												</TableCell>
												<TableCell className="text-right">
													<Badge>Paid</Badge>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : null}
						</Section>
						<Section
							empty="You haven't bought anything with gems yet."
							title="Gems"
						>
							{billing.gems.length ? (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>#</TableHead>
											<TableHead>Bill for</TableHead>
											<TableHead>Paid on</TableHead>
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
												<TableCell>{date(o.date)}</TableCell>
												<TableCell className="text-right tabular-nums">
													<CurrencyAmount amount={o.amount} currency="gems" />
												</TableCell>
												<TableCell className="text-right">
													<Badge>Paid</Badge>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : null}
						</Section>
						<Section empty="No card payments yet." title="Card payments">
							{billing.payments.length ? (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Product</TableHead>
											<TableHead>Date</TableHead>
											<TableHead className="text-right">Total</TableHead>
											<TableHead className="text-right">Status</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{billing.payments.map((p) => (
											<TableRow key={p.id}>
												<TableCell>{p.productName || p.slug}</TableCell>
												<TableCell>{date(p.createdAt)}</TableCell>
												<TableCell className="text-right tabular-nums">
													{formatUsd(p.amountCents, p.currency)}
												</TableCell>
												<TableCell className="text-right">
													<Badge
														variant={
															p.status === "fulfilled" ? "default" : "outline"
														}
													>
														{p.status === "fulfilled" ? "Paid" : p.status}
													</Badge>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : null}
						</Section>
						{billing.giftcards.length ? (
							<Section empty="" title="Gift cards">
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
										{billing.giftcards.map((g) => (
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
												<TableCell>{date(g.createdAt)}</TableCell>
												<TableCell className="text-right">
													<Badge variant={g.redeemed ? "outline" : "default"}>
														{g.redeemed ? "Redeemed" : "Unused"}
													</Badge>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</Section>
						) : null}
						<Section empty="" title="Sponsored servers">
							<p className="p-3 text-muted-foreground text-sm">
								Sponsored server invoices are listed on the{" "}
								<Link className="underline" href="/servers/sponsored">
									Sponsored servers
								</Link>{" "}
								page.
							</p>
						</Section>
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

function Section({
	title,
	empty,
	children,
}: {
	title: string;
	empty: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-2">
			<h2 className="font-semibold">{title}</h2>
			<div className="rounded-lg bg-tint">
				{children ?? (
					<p className="p-3 text-muted-foreground text-sm">{empty}</p>
				)}
			</div>
		</section>
	);
}
