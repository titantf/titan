import type { ServerDetail } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PencilIcon, PlayIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewerDate } from "@/components/core/viewer-date";
import { JoinLink } from "@/components/servers/join-link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RootAccessBar } from "@/components/site/root-access-bar";
import { SignInRequired } from "@/components/site/sign-in-required";
import { gatewayName, usd } from "@/components/support/format";
import { InvoiceTable } from "@/components/support/invoice-table";
import { PayWith } from "@/components/support/pay-options";
import { PersonChip } from "@/components/support/person-chip";
import {
	CancelServerButton,
	CopyButton,
} from "@/components/support/server-actions";
import { load } from "@/components/support/server-api";
import { ServerStatusBadge } from "@/components/support/status-badge";
import { parseRouteNumber } from "@/lib/route-params";
import { NOINDEX } from "@/lib/seo";
import { steamConnectUrl } from "@/lib/steam-connect";

export const metadata: Metadata = { ...NOINDEX, title: "Sponsored server" };

export default async function ServerPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const { number } = await params;
	const n = parseRouteNumber(number);
	if (n === null) {
		notFound();
	}
	const res = await load<ServerDetail>(`/api/support/startups/servers/${n}`);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	const asRoot = res.ok && res.data.access === "root";
	const back = (
		<BackLink
			className="mb-3"
			href={asRoot ? "/admin/support/servers" : "/servers/sponsored/servers"}
		>
			{asRoot ? "Sponsored servers" : "My servers"}
		</BackLink>
	);
	if (!res.ok) {
		return (
			<PageContainer>
				{back}
				<SignInRequired description="Sign in with Steam to manage this server." />
			</PageContainer>
		);
	}
	const { server: s, invoices, canCancel, owner } = res.data;
	return (
		<PageContainer>
			{back}
			{asRoot && owner ? <RootAccessBar owner={owner} readOnly /> : null}
			<PageHeader
				actions={
					<>
						{s.ip && s.status === "active" ? (
							<JoinLink
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={steamConnectUrl(s.ip)}
							>
								<PlayIcon /> Connect
							</JoinLink>
						) : null}
						{res.data.canEdit ? (
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={`/admin/support/servers/${s.number}` as Route}
							>
								<PencilIcon /> Edit
							</Link>
						) : null}
						{canCancel ? (
							<CancelServerButton number={s.number} status={s.status} />
						) : null}
					</>
				}
				description={
					<span className="inline-flex flex-wrap items-center gap-2">
						<span className="font-mono">#{s.number}</span>
						{s.hostname ? (
							<span className="font-mono">{s.hostname}</span>
						) : null}
						<ServerStatusBadge status={s.status} />
					</span>
				}
				title={s.gamemode}
			/>
			<div className="grid gap-4 lg:grid-cols-[1fr_320px]">
				<ServerInfoCard detail={res.data} />
				<BillingColumn detail={res.data} />
			</div>
			<section className="mt-6 space-y-3">
				<h2 className="font-semibold">Invoices</h2>
				{invoices.length > 0 ? (
					<InvoiceTable
						hrefFor={(i) => `/servers/sponsored/invoices/${i}`}
						items={invoices}
						showState
					/>
				) : (
					<p className="text-muted-foreground text-sm">No invoices.</p>
				)}
			</section>
		</PageContainer>
	);
}

function ServerInfoCard({ detail }: { detail: ServerDetail }) {
	const { server: s, owner, live } = detail;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Server info</CardTitle>
			</CardHeader>
			<CardContent>
				<dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
					<dt className="text-muted-foreground">IP</dt>
					<dd className="flex items-center gap-1 font-mono text-xs">
						{s.ip || "Not set yet"} {s.ip ? <CopyButton value={s.ip} /> : null}
					</dd>
					<dt className="text-muted-foreground">Custom IP</dt>
					<dd className="flex items-center gap-1 font-mono text-xs">
						{s.customIp || "None"}
						{s.customIp ? <CopyButton value={s.customIp} /> : null}
					</dd>
					<dt className="text-muted-foreground">Players</dt>
					<dd>
						{live?.online
							? `${live.players}${live.connecting ? ` (+${live.connecting})` : ""}/${live.maxPlayers || s.slots}`
							: "Offline"}
					</dd>
					<dt className="text-muted-foreground">Current map</dt>
					<dd>{live?.map || "None"}</dd>
					<dt className="text-muted-foreground">Region</dt>
					<dd>{s.region}</dd>
					<dt className="text-muted-foreground">Started</dt>
					<dd>
						<ViewerDate at={s.startedAt} />
					</dd>
					<dt className="text-muted-foreground">Plan</dt>
					<dd>
						{s.plan} ({usd(s.amountCents)})
					</dd>
				</dl>
				{owner ? (
					<div className="mt-4 border-t pt-4">
						<PersonChip person={owner} />
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

function BillingColumn({ detail }: { detail: ServerDetail }) {
	const { server: s, billing, lastPayment } = detail;
	return (
		<div className="space-y-4">
			{billing ? (
				<Card size="sm">
					<CardHeader>
						<CardTitle>Next payment</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3 text-sm">
						{billing.dueSoon ? (
							<>
								<p>
									Due on{" "}
									<strong>
										<ViewerDate at={billing.nextPaymentAt} />
									</strong>{" "}
									· {usd(s.amountCents)}
								</p>
								{billing.pay ? <PayWith pay={billing.pay} /> : null}
							</>
						) : (
							<p className="text-muted-foreground">
								Next billing <ViewerDate at={billing.nextPaymentAt} />. An
								invoice will be issued on <ViewerDate at={billing.invoiceOn} />.
							</p>
						)}
					</CardContent>
				</Card>
			) : null}
			{lastPayment ? (
				<Card size="sm">
					<CardHeader>
						<CardTitle>Last payment</CardTitle>
					</CardHeader>
					<CardContent className="text-sm">
						{usd(lastPayment.priceCents)} on{" "}
						{lastPayment.paidAt ? <ViewerDate at={lastPayment.paidAt} /> : "—"}
						{lastPayment.txGateway === "-"
							? ""
							: ` via ${gatewayName(lastPayment.txGateway)}`}
					</CardContent>
				</Card>
			) : null}
		</div>
	);
}
