"use client";

// Black vs White for admins (#380): start an event, end it, call it off, and
// see whether the winners have their contract.
import type { TugAdminEvent } from "@hype/contracts/tug-of-war";
import { Button, buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { StatusPill } from "@/components/admin/kit/status-pill";
import {
	EmptyState,
	Panel,
	PanelTitle,
	StatTile,
} from "@/components/admin/kit/surface";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { TugRope } from "@/components/tug-of-war/tug-rope";
import { standing } from "@/components/tug-of-war/tug-text";
import { countLabel, formatDateTime, formatNumberFull } from "@/lib/format";

import { TugStartForm } from "./tug-start-form";
import { useCancelTug, useEndTug, useTugAdmin } from "./use-tug-admin";

const PILL = {
	cancelled: { text: "Called off", tone: "neutral" },
	ended: { text: "Over", tone: "neutral" },
	live: { text: "On now", tone: "good" },
} as const;

function LiveEvent({ event }: { event: TugAdminEvent }) {
	const end = useEndTug();
	const cancel = useCancelTug();
	const isBusy = end.isPending || cancel.isPending;
	const { black, white } = event.teams;
	return (
		<Panel className="grid gap-5">
			<PanelTitle
				actions={
					<>
						<Link
							className={buttonVariants({ size: "sm", variant: "secondary" })}
							href="/black-vs-white"
						>
							Open the page
						</Link>
						{event.phase === "live" ? (
							<ReasonDialog
								confirmLabel="End it now"
								description="XP earned until now still counts. The side in front wins and gets the reward about two minutes later."
								onConfirm={(reason) =>
									end.mutateAsync({ eventId: event.id, reason })
								}
								title={`End ${event.name}?`}
								trigger={<Button busy={isBusy} size="sm" variant="secondary" />}
							>
								End now
							</ReasonDialog>
						) : null}
						<ReasonDialog
							confirmLabel="Call it off"
							description="Nobody wins and nobody gets the reward. This cannot be undone."
							destructive
							onConfirm={(reason) =>
								cancel.mutateAsync({ eventId: event.id, reason })
							}
							title={`Call off ${event.name}?`}
							trigger={<Button busy={isBusy} size="sm" variant="destructive" />}
						>
							Call off
						</ReasonDialog>
					</>
				}
				hint={
					event.phase === "live"
						? `Ends ${formatDateTime(event.endsAt)}. XP until ${formatDateTime(event.countedTo)} is counted.`
						: "The time is up. The last XP is being added."
				}
				title={event.name}
			/>
			<TugRope event={event} />
			<div className="grid gap-3 sm:grid-cols-2">
				{[
					{ label: "Black", team: black },
					{ label: "White", team: white },
				].map(({ label, team }) => (
					<StatTile
						className="bg-tint"
						hint={`${countLabel(team.players, "player")}, ${formatNumberFull(team.active)} active, ${formatNumberFull(team.xp)} XP in all`}
						key={label}
						label={`${label}, XP a player`}
						value={formatNumberFull(team.score)}
					/>
				))}
			</div>
		</Panel>
	);
}

function PastEvent({ event }: { event: TugAdminEvent }) {
	const pill = PILL[event.status];
	const isCancelled = event.status === "cancelled";
	return (
		<li className="grid gap-1 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="min-w-0 text-pretty font-semibold">{event.name}</p>
				<StatusPill tone={pill.tone}>{pill.text}</StatusPill>
			</div>
			<p className="text-muted-foreground text-sm">
				{formatDateTime(event.startsAt)} to {formatDateTime(event.endedAt)}
			</p>
			{isCancelled ? null : (
				<p className="text-sm tabular-nums">
					{standing(event)}{" "}
					{event.winner
						? `${formatNumberFull(event.rewarded)} of ${countLabel(event.winners, "winner")} have ${event.reward?.name ?? "the reward contract"}.`
						: null}
				</p>
			)}
			{event.rewardProblem ? (
				<p className="font-semibold text-destructive text-sm">
					{event.rewardProblem}
				</p>
			) : null}
		</li>
	);
}

export function TugAdminView() {
	const query = useTugAdmin();
	const events = query.data?.events ?? [];
	const live = events.find((e) => e.status === "live");
	const past = events.filter((e) => e !== live);
	return (
		<QueryState
			empty={null}
			error={query.data ? null : query.error}
			isEmpty={false}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={<SkeletonList className="h-28" count={3} />}
		>
			<div className="grid gap-5">
				{live ? (
					<LiveEvent event={live} />
				) : (
					<TugStartForm packs={query.data?.packs ?? []} />
				)}
				<section className="grid gap-3">
					<h2 className="font-semibold text-lg">Earlier events</h2>
					{past.length > 0 ? (
						<ul className="grid gap-2">
							{past.map((event) => (
								<PastEvent event={event} key={event.id} />
							))}
						</ul>
					) : (
						<EmptyState className="py-8" title="No event has been held yet" />
					)}
				</section>
			</div>
		</QueryState>
	);
}
