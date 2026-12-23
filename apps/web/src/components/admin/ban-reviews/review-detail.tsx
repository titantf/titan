"use client";

import { hasRole } from "@hype/auth/role-rank";
import {
	type BanReviewDetail,
	type BanReviewPerson,
	banLiftText,
} from "@hype/contracts/ban-reviews";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { PageHeader } from "@/components/site/page-header";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";

import {
	BAN_REVIEWS_KEY,
	banLength,
	CasePill,
	KindPill,
	MyVotePill,
	VoteProgress,
} from "./review-bits";
import { DecideForm, VoteForm } from "./review-forms";

const REQUEST_TITLE = {
	appeal: "The player's appeal",
	ban: "Why it is under review",
	unban: "The unban request",
} as const;

/** One case: the ban, why it is up for a vote, every vote, and the forms. */
export function BanReviewDetailView({
	initial,
	viewerRole,
}: {
	initial: BanReviewDetail;
	viewerRole: string;
}) {
	const { data } = useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<BanReviewDetail>(`/api/admin/ban-reviews/${initial.id}`),
		queryKey: [...BAN_REVIEWS_KEY, "detail", initial.id],
	});
	const review = data ?? initial;
	const open = review.status === "open";
	const root = hasRole(viewerRole, "root");
	const liftedAs = banLiftText(review.falseBan);
	return (
		<>
			<PageHeader
				badge={
					<span className="flex flex-wrap gap-2">
						<KindPill kind={review.kind} />
						<CasePill review={review} />
						<MyVotePill review={review} />
					</span>
				}
				description={
					open
						? `Opened ${formatDate(review.createdAt)}. Goes to root if still open after ${formatDate(review.dueAt)}; the ban stays meanwhile.`
						: `Decided ${formatDate(review.decidedAt ?? review.createdAt)}.`
				}
				title={`Ban review: ${review.player.name}`}
			/>
			<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
				<div className="grid min-w-0 gap-5">
					<BanPanel review={review} />
					<RequestPanel review={review} />
					<VotesPanel review={review} />
				</div>
				<div className="grid gap-5">
					<Panel>
						<PanelTitle title={open ? "The vote so far" : "Result"} />
						<VoteProgress className="mt-4" review={review} />
						{liftedAs ? (
							<p className="mt-4 font-medium text-sm">{liftedAs}</p>
						) : null}
						{review.closingNote ? (
							<p className="mt-4 text-sm">
								<span className="text-muted-foreground">
									{review.decidedBy ? `${review.decidedBy.name}: ` : ""}
								</span>
								{review.closingNote}
							</p>
						) : null}
						{review.waitingOn.length > 0 ? (
							<div className="mt-4 grid gap-2">
								<p className="text-muted-foreground text-xs">
									Still to vote ({review.waitingOn.length})
								</p>
								<PeopleList people={review.waitingOn} />
							</div>
						) : null}
					</Panel>
					{review.canVote ? <VoteForm review={review} /> : null}
					{open && root ? <DecideForm review={review} /> : null}
				</div>
			</div>
		</>
	);
}

function BanPanel({ review }: { review: BanReviewDetail }) {
	return (
		<Panel>
			<PanelTitle title="The ban" />
			<div className="mt-4 grid gap-4 sm:grid-cols-2">
				<Person
					avatar={review.player.avatar}
					id={review.player.id}
					name={review.player.name}
					steamId={review.player.steamId}
					sub="Player"
				/>
				{review.ban.issuedBy ? (
					<Person
						avatar={review.ban.issuedBy.avatar}
						id={review.ban.issuedBy.id}
						name={review.ban.issuedBy.name}
						steamId={review.ban.issuedBy.steamId}
						sub="Issued the ban"
					/>
				) : null}
			</div>
			<dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
				<dt className="text-muted-foreground">Reason</dt>
				<dd className="whitespace-pre-wrap break-words">
					{review.ban.reason || "No reason given"}
				</dd>
				<dt className="text-muted-foreground">Length</dt>
				<dd>{banLength(review.ban)}</dd>
			</dl>
		</Panel>
	);
}

function RequestPanel({ review }: { review: BanReviewDetail }) {
	const ticket = review.ticketNumber;
	if (!(review.requestReason || review.requestedBy || ticket)) {
		return null;
	}
	return (
		<Panel>
			<PanelTitle
				actions={
					ticket ? (
						<Link
							className="rounded-md font-medium text-brand-text text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							href={`/admin/support/tickets/${ticket}` as Route}
						>
							Appeal ticket #{ticket}
						</Link>
					) : null
				}
				hint={
					ticket
						? "The result is posted on the ticket and emailed to the player."
						: undefined
				}
				title={REQUEST_TITLE[review.kind]}
			/>
			{review.requestedBy ? (
				<Person
					avatar={review.requestedBy.avatar}
					className="mt-4"
					id={review.requestedBy.id}
					name={review.requestedBy.name}
					steamId={review.requestedBy.steamId}
					sub="Asked to lift it"
				/>
			) : null}
			{review.requestReason ? (
				<p className="mt-4 whitespace-pre-wrap break-words rounded-lg bg-tint p-3 text-sm">
					{review.requestReason}
				</p>
			) : null}
		</Panel>
	);
}

function VotesPanel({ review }: { review: BanReviewDetail }) {
	return (
		<Panel>
			<PanelTitle
				hint="Every vote and its reason is open to all staff."
				title={`Votes (${review.votes.length})`}
			/>
			{review.votes.length === 0 ? (
				<p className="mt-4 text-muted-foreground text-sm">No votes yet.</p>
			) : (
				<ul className="mt-4 grid gap-3">
					{review.votes.map((v) => (
						<li className="grid gap-2 rounded-lg bg-tint p-3" key={v.voter.id}>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<Person
									avatar={v.voter.avatar}
									id={v.voter.id}
									name={v.voter.name}
									size="sm"
									steamId={v.voter.steamId}
								/>
								<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
									<StatusPill tone={v.choice === "lift" ? "good" : "bad"}>
										{v.choice === "lift" ? "Lift" : "Keep"}
									</StatusPill>
									{v.falseBan === null ? null : (
										<span className="text-muted-foreground text-xs">
											{banLiftText(v.falseBan)}
										</span>
									)}
									<StaffTime
										className="text-muted-foreground text-xs"
										date={v.createdAt}
										relative={false}
									/>
								</span>
							</div>
							<p className="whitespace-pre-wrap break-words text-sm">
								{v.reason}
							</p>
						</li>
					))}
				</ul>
			)}
		</Panel>
	);
}

function PeopleList({ people }: { people: BanReviewPerson[] }) {
	return (
		<ul className="grid gap-2">
			{people.map((p) => (
				<li key={p.id}>
					<Person
						avatar={p.avatar}
						id={p.id}
						name={p.name}
						size="sm"
						steamId={p.steamId}
					/>
				</li>
			))}
		</ul>
	);
}
