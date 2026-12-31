import type { MySponsoredServers } from "@hype/contracts/sponsored-server-panel";
import type {
	Billing,
	LiveStatus,
	SponsoredServer,
} from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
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
import { PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { ViewerDate } from "@/components/core/viewer-date";
import { MySponsoredServerList } from "@/components/servers/sponsored/my-servers";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { usd } from "@/components/support/format";
import { CopyButton } from "@/components/support/server-actions";
import { load } from "@/components/support/server-api";
import { ServerStatusBadge } from "@/components/support/status-badge";
import { SupportTabs } from "@/components/support/support-tabs";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description: "The Titan servers you sponsor and that have been set up.",
	path: "/servers/sponsored/servers",
	title: "My sponsored servers",
});

export default async function MyServersPage() {
	const [res, mine] = await Promise.all([
		load<{
			items: (SponsoredServer & {
				billing: Billing | null;
				live: LiveStatus | null;
			})[];
		}>("/api/support/startups/servers"),
		load<MySponsoredServers>("/api/servers/sponsored/mine"),
	]);
	const managed = mine.ok ? mine.data.items : [];
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				actions={
					<Link
						className={buttonVariants({ size: "sm" })}
						href="/servers/sponsored/order"
					>
						<PlusIcon /> New server
					</Link>
				}
				description="Servers that have been set up. Track new orders in billing."
				title="My sponsored servers"
			/>
			{res.ok ? null : (
				<SignInRequired description="Sign in with Steam to manage your sponsored servers." />
			)}
			{managed.length > 0 ? <MySponsoredServerList items={managed} /> : null}
			{res.ok && res.data.items.length === 0 && managed.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>You have no sponsored servers</EmptyTitle>
						<EmptyDescription>
							Only servers that completed setup appear here. Track new orders in{" "}
							<Link className="underline" href="/servers/sponsored/billing">
								server invoices
							</Link>
							.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/servers/sponsored/order"
						>
							Place an order
						</Link>
					</EmptyContent>
				</Empty>
			) : null}
			{res.ok && res.data.items.length > 0 ? (
				<section className="space-y-3">
					{managed.length > 0 ? (
						<h2 className="font-semibold">Your orders</h2>
					) : null}
					<div className="grid gap-3 md:grid-cols-2">
						{res.data.items.map((s) => (
							<Card key={s.id} size="sm">
								<CardHeader>
									<CardTitle className="flex items-center justify-between gap-2">
										<Link
											className="truncate hover:underline"
											href={`/servers/sponsored/servers/${s.number}` as Route}
										>
											{s.gamemode}
										</Link>
										<ServerStatusBadge status={s.status} />
									</CardTitle>
								</CardHeader>
								<CardContent>
									<dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
										<dt className="text-muted-foreground">Sponsor ID</dt>
										<dd className="break-words font-mono text-xs">
											{s.hostname || "None"}
										</dd>
										<dt className="text-muted-foreground">Region</dt>
										<dd className="truncate">{s.region}</dd>
										<dt className="text-muted-foreground">IP</dt>
										<dd className="flex items-center gap-1 font-mono text-xs">
											<span className="min-w-0 break-all">
												{s.ip || "Not set yet"}
											</span>
											{s.ip ? <CopyButton value={s.ip} /> : null}
										</dd>
										<dt className="text-muted-foreground">Players</dt>
										<dd>
											{s.live?.online
												? `${s.live.players}/${s.live.maxPlayers || s.slots} · ${s.live.map}`
												: "Offline"}
										</dd>
										<dt className="text-muted-foreground">Plan</dt>
										<dd>
											{s.plan} · {usd(s.amountCents)}
										</dd>
										{s.billing ? (
											<>
												<dt className="text-muted-foreground">Next billing</dt>
												<dd>
													<ViewerDate at={s.billing.nextPaymentAt} />
												</dd>
											</>
										) : null}
									</dl>
								</CardContent>
							</Card>
						))}
					</div>
				</section>
			) : null}
		</PageContainer>
	);
}
