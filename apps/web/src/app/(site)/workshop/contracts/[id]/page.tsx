// One workshop contract: tasks, slots, completions, whether the viewer can take it;
// the author also sees the escrow and can cancel. Anyone signed in can report it.
import type {
	PlayerContractDetail,
	PlayerContractLedger,
} from "@hype/contracts/player-contracts";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import { CopyIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, type ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import {
	CancelJobButton,
	ReportJobButton,
} from "@/components/player-contracts/detail-actions";
import {
	dollars,
	rewardText,
	runLimitLabel,
	STATUS_LABEL,
	taskSentence,
} from "@/components/player-contracts/format";
import { RewardChips } from "@/components/player-contracts/reward-chips";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PlayerLink } from "@/components/social/profile-hover";
import { apiGetOrNull } from "@/lib/api";
import { describe, pageMetadata } from "@/lib/seo";
import { sentences } from "@/lib/seo-schema-workshop";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** The job for metadata and page (one read); a bad or unknown id → 404. */
const load = cache(async (id: string) => {
	const job = OBJECT_ID.test(id)
		? await apiGetOrNull<PlayerContractDetail>(`/api/player-contracts/${id}`)
		: null;
	if (!job) {
		notFound();
	}
	return job;
});

/** "Workshop contract by Heavy paying $20: Get 10 kills as Scout on any map, and 2 more tasks. 3 of 5 slots left." */
function jobDescription(job: PlayerContractDetail): string {
	const [first, ...rest] = job.tasks;
	const more =
		rest.length > 0
			? `, and ${rest.length} more task${rest.length === 1 ? "" : "s"}`
			: "";
	return sentences(
		`Workshop contract by ${job.author.name} paying ${rewardText(job)}${first ? `: ${taskSentence(first)}${more}` : ""}.`,
		job.status === "live"
			? `${job.slotsLeft} of ${job.slots} slots left.`
			: `${STATUS_LABEL[job.status]}.`,
		job.description
	);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const job = await load((await params).id);
	return pageMetadata({
		description: describe(jobDescription(job)),
		// Only a live bounty can be taken; pending, rejected, ended and the rest are not.
		noindex: job.status !== "live",
		path: `/workshop/contracts/${job.id}`,
		title: `${job.name} · Workshop contracts`,
	});
}

/** Items the author put in, wherever they are now. */
const itemsOf = (ledger: PlayerContractLedger) =>
	ledger.itemsHeld + ledger.itemsPaid + ledger.itemsReturned;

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

/** Cancel (the author, while they can), Duplicate and Report. */
const JobActions = ({ job }: { job: PlayerContractDetail }) => (
	<>
		{job.canCancel && job.ledger ? (
			<CancelJobButton
				escrowCents={job.ledger.escrowCents}
				id={job.id}
				itemsHeld={job.ledger.itemsHeld}
			/>
		) : null}
		<Link
			className={buttonVariants({ size: "sm", variant: "ghost" })}
			href={`/workshop/contracts/new?from=${job.id}` as Route}
		>
			<CopyIcon />
			Duplicate
		</Link>
		<ReportJobButton id={job.id} />
	</>
);

/** The credits one completion pays; "Items" when it pays items only. */
const RewardValue = ({ job }: { job: PlayerContractDetail }) =>
	job.rewardCents > 0 || job.itemRewards.length === 0 ? (
		<span className="inline-flex items-center gap-1">
			<CreditsIcon className="size-4" />
			{dollars(job.rewardCents)}
			<span className="sr-only"> credits</span>
		</span>
	) : (
		"Items"
	);

/** Whether the viewer can take it, or a sign-in button while it is live. */
function TakePanel({ job }: { job: PlayerContractDetail }) {
	const { eligibility } = job;
	if (!eligibility) {
		return eligibility === null && job.status === "live" ? (
			<Panel title="Take this contract">
				<p className="text-muted-foreground text-sm">
					Sign in to see whether you can take it.
				</p>
				<SteamSignInButton callbackURL={`/workshop/contracts/${job.id}`} />
			</Panel>
		) : null;
	}
	if (eligibility.ok) {
		return (
			<Panel title="You can take this contract">
				<p className="text-muted-foreground text-sm">
					Join any server, open the ConTracker and pick it from the limited
					contracts. Finish within {runLimitLabel(job.runLimitHours)} and turn
					it in.
				</p>
			</Panel>
		);
	}
	return (
		<Panel title="You cannot take this contract">
			<ul className="space-y-1 text-muted-foreground text-sm">
				{eligibility.reasons.map((r) => (
					<li key={r}>{r}</li>
				))}
			</ul>
		</Panel>
	);
}

export default async function PlayerJobPage({ params }: Props) {
	const job = await load((await params).id);
	return (
		<PageContainer className="max-w-5xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Workshop", path: "/workshop" },
					{ name: "Workshop contracts", path: "/workshop/contracts" },
					{ name: job.name, path: `/workshop/contracts/${job.id}` },
				])}
			/>
			<BackLink href="/workshop/contracts">Workshop contracts</BackLink>
			<PageHeader
				actions={<JobActions job={job} />}
				badge={<Badge variant="secondary">{STATUS_LABEL[job.status]}</Badge>}
				description={job.description || undefined}
				title={job.name}
			/>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
				<div className="space-y-4">
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						<Stat label="Reward" value={<RewardValue job={job} />} />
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
					{job.itemRewards.length > 0 ? (
						<Panel title="Items for each player who finishes">
							<RewardChips rewards={job.itemRewards} />
						</Panel>
					) : null}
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
										<span className="text-right text-muted-foreground">
											{rewardText({
												itemRewards: c.itemRewards,
												rewardCents: c.cents,
											})}{" "}
											<RelativeTime date={c.paidAt} />
										</span>
									</li>
								))}
							</ul>
						)}
					</Panel>
				</div>
				<div className="space-y-4">
					<TakePanel job={job} />
					{job.ledger ? (
						<Panel
							title={itemsOf(job.ledger) > 0 ? "Money and items" : "Money"}
						>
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
								{itemsOf(job.ledger) > 0
									? (
											[
												["Items held", job.ledger.itemsHeld],
												["Items paid to players", job.ledger.itemsPaid],
												["Items returned to you", job.ledger.itemsReturned],
											] as const
										).map(([label, count]) => (
											<div className="flex justify-between" key={label}>
												<dt className="text-muted-foreground">{label}</dt>
												<dd className="tabular-nums">{count}</dd>
											</div>
										))
									: null}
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
