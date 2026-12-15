// One player job: tasks, slots, completions, whether the viewer can take it;
// the author also sees the escrow and can cancel. Anyone signed in can report it.
import type { PlayerContractDetail } from "@hype/contracts/player-contracts";
import { Badge } from "@hype/ui/components/badge";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import {
	CancelJobButton,
	ReportJobButton,
} from "@/components/player-contracts/detail-actions";
import {
	dollars,
	runLimitLabel,
	STATUS_LABEL,
	taskSentence,
} from "@/components/player-contracts/format";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PlayerLink } from "@/components/social/profile-hover";
import { apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

async function load(id: string) {
	return OBJECT_ID.test(id)
		? await apiGetOrNull<PlayerContractDetail>(`/api/player-contracts/${id}`)
		: null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const job = await load((await params).id);
	return job
		? {
				description: job.description.slice(0, 200),
				title: `${job.name} - Player jobs`,
			}
		: { title: "Player jobs" };
}

function Panel({ children, title }: { children: ReactNode; title: string }) {
	return (
		<section className="space-y-2 rounded-xl bg-card p-4">
			<h2 className="font-semibold text-sm">{title}</h2>
			{children}
		</section>
	);
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="rounded-lg bg-muted/50 px-3 py-2">
			<p className="text-muted-foreground text-xs">{label}</p>
			<p className="font-semibold">{value}</p>
		</div>
	);
}

export default async function PlayerJobPage({ params }: Props) {
	const job = await load((await params).id);
	if (!job) {
		notFound();
	}
	return (
		<PageContainer className="max-w-5xl">
			<BackLink href="/workshop/contracts">Player jobs</BackLink>
			<PageHeader
				actions={
					<>
						{job.canCancel && job.ledger ? (
							<CancelJobButton
								escrowCents={job.ledger.escrowCents}
								id={job.id}
							/>
						) : null}
						<ReportJobButton id={job.id} />
					</>
				}
				badge={<Badge variant="secondary">{STATUS_LABEL[job.status]}</Badge>}
				description={job.description || undefined}
				title={job.name}
			/>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
				<div className="space-y-4">
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						<Stat
							label="Reward"
							value={
								<span className="inline-flex items-center gap-1">
									<CreditsIcon className="size-4" />
									{dollars(job.rewardCents)}
									<span className="sr-only"> credits</span>
								</span>
							}
						/>
						<Stat
							label="Slots left"
							value={`${job.slotsLeft} of ${job.slots}`}
						/>
						<Stat label="Completions" value={job.completions} />
						<Stat
							label="Time per run"
							value={runLimitLabel(job.runLimitHours)}
						/>
					</div>
					<Panel title="Tasks">
						<ol className="space-y-1.5">
							{job.tasks.map((t) => (
								<li
									className="rounded-md bg-muted/50 px-3 py-2 text-sm"
									key={t.name}
								>
									{taskSentence(t)}
								</li>
							))}
						</ol>
						<p className="text-muted-foreground text-xs">
							Posted by {job.author.name}.{" "}
							{job.endsAt ? (
								<>
									Leaves the board <RelativeTime date={job.endsAt} />.
								</>
							) : null}
						</p>
					</Panel>
					<Panel title="Completed by">
						{job.completionsList.length === 0 ? (
							<p className="text-muted-foreground text-sm">Nobody yet.</p>
						) : (
							<ul className="space-y-1 text-sm">
								{job.completionsList.map((c) => (
									<li
										className="flex justify-between gap-3"
										key={`${c.steamId}-${c.paidAt}`}
									>
										<PlayerLink className="hover:underline" steamId={c.steamId}>
											{c.name}
										</PlayerLink>
										<span className="inline-flex items-center gap-1 text-muted-foreground">
											<CreditsIcon className="size-3.5" />
											{dollars(c.cents)} <RelativeTime date={c.paidAt} />
										</span>
									</li>
								))}
							</ul>
						)}
					</Panel>
				</div>
				<div className="space-y-4">
					{job.eligibility ? (
						<Panel
							title={
								job.eligibility.ok
									? "You can take this job"
									: "You cannot take this job"
							}
						>
							{job.eligibility.ok ? (
								<p className="text-muted-foreground text-sm">
									Join any server, open the ConTracker and pick it from the
									limited contracts. Finish within{" "}
									{runLimitLabel(job.runLimitHours)} and turn it in.
								</p>
							) : (
								<ul className="space-y-1 text-muted-foreground text-sm">
									{job.eligibility.reasons.map((r) => (
										<li key={r}>{r}</li>
									))}
								</ul>
							)}
						</Panel>
					) : null}
					{job.eligibility === null && job.status === "live" ? (
						<Panel title="Take this job">
							<p className="text-muted-foreground text-sm">
								Sign in to see whether you can take it.
							</p>
							<SteamSignInButton
								callbackURL={`/workshop/contracts/${job.id}`}
							/>
						</Panel>
					) : null}
					{job.ledger ? (
						<Panel title="Money">
							<dl className="space-y-1 text-sm">
								{(
									[
										["Pool paid in", job.ledger.poolCents],
										["Paid to players", job.ledger.paidCents],
										["In escrow", job.ledger.escrowCents],
										["Refunded to you", job.ledger.refundedCents],
										["Listing fee", job.ledger.feeCents],
									] as const
								).map(([label, cents]) => (
									<div className="flex justify-between" key={label}>
										<dt className="text-muted-foreground">{label}</dt>
										<dd className="inline-flex items-center gap-1 tabular-nums">
											<CreditsIcon className="size-3.5" />
											<Credits cents={cents} />
										</dd>
									</div>
								))}
							</dl>
							{job.activeRuns > 0 ? (
								<p className="text-muted-foreground text-xs">
									{job.activeRuns} player
									{job.activeRuns === 1 ? " is" : "s are"} working on it now, so
									it cannot be cancelled.
								</p>
							) : null}
						</Panel>
					) : null}
					{job.review ? (
						<Panel title="Review">
							<p className="text-sm">{job.review.reason}</p>
						</Panel>
					) : null}
				</div>
			</div>
		</PageContainer>
	);
}
