"use client";

// One ban case in full: the ban, why it is up for a vote, what is on record
// about the player, and the vote. The list and the page of one case show the
// same thing (#2002).
import type { BanReviewDetail } from "@hype/contracts/ban-reviews";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { AppealMessages } from "@/components/admin/ban-appeals/ban-appeal-messages";
import { PlayerEvidence } from "@/components/admin/ban-appeals/player-evidence";
import { banAppealQuery } from "@/components/admin/ban-appeals/use-ban-appeals";
import {
	CASE_LINK,
	CaseColumns,
	CaseSection,
} from "@/components/admin/kit/case-card";
import { Person } from "@/components/admin/kit/person";
import { Fold } from "@/components/core/fold";

import { BanVote } from "./ban-vote";
import { BanLength } from "./review-bits";

export function ReviewBody({
	review,
	root,
	votesOpen,
}: {
	review: BanReviewDetail;
	root: boolean;
	/** The votes and reasons stand open from the start. */
	votesOpen?: boolean;
}) {
	return (
		<CaseColumns
			aside={<BanVote review={review} root={root} votesOpen={votesOpen} />}
		>
			<TheBan review={review} />
			<TheRequest review={review} />
			<PlayerEvidence evidence={review.evidence} />
		</CaseColumns>
	);
}

function TheBan({ review: { ban, player } }: { review: BanReviewDetail }) {
	return (
		<CaseSection title="The ban">
			<div className="grid gap-3 sm:grid-cols-2">
				<Person
					avatar={player.avatar}
					id={player.id}
					name={player.name}
					steamId={player.steamId}
					sub={player.steamId ?? "Player"}
				/>
				{ban.issuedBy ? (
					<Person
						avatar={ban.issuedBy.avatar}
						id={ban.issuedBy.id}
						name={ban.issuedBy.name}
						steamId={ban.issuedBy.steamId}
						sub="Issued the ban"
					/>
				) : (
					<p className="self-center text-muted-foreground text-sm">
						Nobody on record issued it.
					</p>
				)}
			</div>
			<Words>{ban.reason || "No reason given"}</Words>
			<p className="text-muted-foreground text-sm">
				<BanLength ban={ban} />
			</p>
		</CaseSection>
	);
}

/** Text somebody wrote, cut when it is long. */
function Words({ children }: { children: ReactNode }) {
	return (
		<Fold className="rounded-lg bg-tint p-3">
			<p className="whitespace-pre-wrap break-words text-sm">{children}</p>
		</Fold>
	);
}

const REQUEST_TITLE = {
	appeal: "The player's appeal",
	ban: "Why it is under review",
	unban: "The unban request",
} as const;

/** Who asked to lift it and why; with an appeal, what the player wrote. */
function TheRequest({ review }: { review: BanReviewDetail }) {
	const { kind, requestedBy, requestReason, ticketNumber } = review;
	const { data: appeal, isLoading } = useQuery({
		...banAppealQuery(ticketNumber ?? 0),
		enabled: ticketNumber !== null,
	});
	if (!(requestReason || requestedBy || ticketNumber)) {
		return null;
	}
	// An appeal's own text is the first message of its conversation.
	const reason =
		(appeal || isLoading) && kind === "appeal" ? null : requestReason;
	return (
		<CaseSection
			actions={
				ticketNumber ? (
					<Link
						className={`${CASE_LINK} font-medium text-brand-text text-sm`}
						href={`/admin/ban-appeals/${ticketNumber}` as Route}
					>
						Ban appeal #{ticketNumber}
					</Link>
				) : null
			}
			hint={
				ticketNumber
					? "The result is posted on the appeal and emailed to the player."
					: undefined
			}
			title={REQUEST_TITLE[kind]}
		>
			{requestedBy ? (
				<Person
					avatar={requestedBy.avatar}
					id={requestedBy.id}
					name={requestedBy.name}
					steamId={requestedBy.steamId}
					sub="Asked to lift it"
				/>
			) : null}
			{reason ? <Words>{reason}</Words> : null}
			{appeal ? <AppealMessages messages={appeal.messages} /> : null}
			{/* A conversation is long: without its place, what stands below the
			    case came into view and was pushed out again (#5686). */}
			{isLoading ? (
				<Skeleton className="h-[50svh] min-h-96 rounded-lg" />
			) : null}
		</CaseSection>
	);
}
