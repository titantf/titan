// The contracts I posted: their status, money and my totals as an author.
import type { PlayerContractMine } from "@hype/contracts/player-contracts";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";
import { Credits, Num } from "@/components/core/num";
import { HandlerFact } from "@/components/merchants/handler-fact";
import { mineFact } from "@/components/merchants/handler-facts";
import { JobCard } from "@/components/player-contracts/job-card";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "My contracts" };

export default async function MyJobsPage() {
	const mine = await apiGetForPage<PlayerContractMine>(
		"/api/player-contracts/mine",
		undefined,
		{ callbackURL: "/workshop/contracts/mine" }
	);
	const stats = [
		["Funded", mine.stats.fundedCents, "credits"],
		["Paid to players", mine.stats.paidCents, "credits"],
		["Refunded", mine.stats.refundedCents, "credits"],
		["Fees", mine.stats.feesCents, "credits"],
		["Completions", mine.stats.completions, "count"],
	] as const;
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop/contracts">Workshop contracts</BackLink>
			<PageHeader
				actions={
					mine.author.eligibility.ok ? (
						<Link className={buttonVariants()} href="/workshop/contracts/new">
							Design a contract
						</Link>
					) : null
				}
				description={
					mine.author.trusted
						? "Your contracts go live at once."
						: "Your contracts wait for staff review before they go live."
				}
				title="My contracts"
			/>
			<HandlerFact fact={mineFact(mine)} topic="mine" />
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
					{stats.map(([label, value, kind]) => (
						<div className="rounded-lg bg-card px-3 py-2" key={label}>
							<p className="text-muted-foreground text-xs">{label}</p>
							<p className="font-semibold">
								{kind === "credits" ? (
									<Credits cents={value} />
								) : (
									<Num value={value} />
								)}
							</p>
						</div>
					))}
				</div>
				{mine.author.eligibility.ok ? null : (
					<div className="rounded-xl bg-muted/50 p-4 text-sm">
						<p className="font-medium">You cannot post a contract yet</p>
						<ul className="text-muted-foreground">
							{mine.author.eligibility.reasons.map((r) => (
								<li key={r}>{r}</li>
							))}
						</ul>
					</div>
				)}
				{mine.items.length === 0 ? (
					<p className="rounded-xl bg-muted/40 p-6 text-center text-muted-foreground text-sm">
						You have not posted a contract yet.
					</p>
				) : (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{mine.items.map((job) => (
							<div className="space-y-1" key={job.id}>
								<JobCard job={job} />
								<p className="px-1 text-muted-foreground text-xs">
									In escrow <Credits cents={job.ledger.escrowCents} />, paid{" "}
									<Credits cents={job.ledger.paidCents} />, refunded{" "}
									<Credits cents={job.ledger.refundedCents} />
									{job.ledger.itemsHeld +
										job.ledger.itemsPaid +
										job.ledger.itemsReturned >
									0
										? `. Items: ${job.ledger.itemsHeld} held, ${job.ledger.itemsPaid} paid, ${job.ledger.itemsReturned} returned`
										: null}
								</p>
							</div>
						))}
					</div>
				)}
			</div>
		</PageContainer>
	);
}
