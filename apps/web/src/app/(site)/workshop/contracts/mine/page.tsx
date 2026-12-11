// The jobs I posted: their status, money and my totals as an author.
import type { PlayerContractMine } from "@hype/contracts/player-contracts";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { JobCard } from "@/components/player-contracts/job-card";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { formatCredits } from "@/lib/format";

export const metadata: Metadata = { title: "My jobs" };

export default async function MyJobsPage() {
	const mine = await apiGetForPage<PlayerContractMine>(
		"/api/player-contracts/mine",
		undefined,
		{ callbackURL: "/workshop/contracts/mine" }
	);
	const stats = [
		["Funded", formatCredits(mine.stats.fundedCents)],
		["Paid to players", formatCredits(mine.stats.paidCents)],
		["Refunded", formatCredits(mine.stats.refundedCents)],
		["Fees", formatCredits(mine.stats.feesCents)],
		["Completions", String(mine.stats.completions)],
	] as const;
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop/contracts">Player Jobs</BackLink>
			<PageHeader
				actions={
					mine.author.eligibility.ok ? (
						<Link className={buttonVariants()} href="/workshop/contracts/new">
							Design a job
						</Link>
					) : null
				}
				description={
					mine.author.trusted
						? "Your jobs go live at once."
						: "Your jobs wait for staff review before they go live."
				}
				title="My jobs"
			/>
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
					{stats.map(([label, value]) => (
						<div className="bg-card rounded-lg px-3 py-2" key={label}>
							<p className="text-muted-foreground text-xs">{label}</p>
							<p className="font-semibold">{value}</p>
						</div>
					))}
				</div>
				{mine.author.eligibility.ok ? null : (
					<div className="bg-muted/50 rounded-xl p-4 text-sm">
						<p className="font-medium">You cannot post a job yet</p>
						<ul className="text-muted-foreground">
							{mine.author.eligibility.reasons.map((r) => (
								<li key={r}>{r}</li>
							))}
						</ul>
					</div>
				)}
				{mine.items.length === 0 ? (
					<p className="bg-muted/40 text-muted-foreground rounded-xl p-6 text-center text-sm">
						You have not posted a job yet.
					</p>
				) : (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{mine.items.map((job) => (
							<div className="space-y-1" key={job.id}>
								<JobCard job={job} />
								<p className="text-muted-foreground px-1 text-xs">
									In escrow {formatCredits(job.ledger.escrowCents)}, paid{" "}
									{formatCredits(job.ledger.paidCents)}, refunded{" "}
									{formatCredits(job.ledger.refundedCents)}
								</p>
							</div>
						))}
					</div>
				)}
			</div>
		</PageContainer>
	);
}
