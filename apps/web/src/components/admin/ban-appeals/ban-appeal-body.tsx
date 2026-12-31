"use client";

// One ban appeal in full: the ban, the conversation, what is on record about
// the player, the staff vote and the decision. The list and the page of one
// appeal show the same thing (#2002).
import type {
	AdminBanAppealDetail,
	BanAppealVote,
} from "@hype/contracts/admin-ban-appeals";
import { isOpenBanAppeal } from "@hype/contracts/ban-appeal";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BanVote } from "@/components/admin/ban-reviews/ban-vote";
import {
	reviewHref,
	reviewQuery,
} from "@/components/admin/ban-reviews/use-ban-reviews";
import {
	CASE_LINK,
	CaseColumns,
	CaseSection,
} from "@/components/admin/kit/case-card";
import { Fact } from "@/components/admin/kit/fact";
import { RolePill } from "@/components/admin/kit/status-pill";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { toast } from "@/lib/toast";

import { Conversation, StaffNotes } from "./ban-appeal-conversation";
import { DecisionForm } from "./ban-appeal-decide";
import { EditBanAppealButton } from "./ban-appeal-editor";
import { PlayerHistory, TheBan } from "./ban-appeal-panels";
import { PlayerEvidence } from "./player-evidence";
import { useDeleteBanAppeal, useUpdateBanAppeal } from "./use-ban-appeals";

export function AppealBody({
	appeal,
	canDelete = false,
	root,
	votesOpen,
}: {
	appeal: AdminBanAppealDetail;
	/** Admins delete, on the appeal's own page (the API checks the same). */
	canDelete?: boolean;
	/** Root decides over a running staff vote. */
	root: boolean;
	/** The votes and reasons stand open from the start. */
	votesOpen?: boolean;
}) {
	const { status, vote } = appeal;
	const open = isOpenBanAppeal(status);
	return (
		<CaseColumns
			aside={
				<>
					<Facts appeal={appeal} />
					{vote ? <StaffVote open={votesOpen} vote={vote} /> : null}
					{open ? (
						<DecisionForm
							appeal={appeal}
							key={vote?.open ? vote.id : "no-vote"}
							root={root}
						/>
					) : null}
					<div className="flex flex-wrap gap-2">
						{open ? (
							<EditBanAppealButton appeal={appeal} />
						) : (
							<ReopenButton appeal={appeal} />
						)}
						{canDelete ? <DeleteButton appeal={appeal} /> : null}
					</div>
				</>
			}
		>
			<TheBan appeal={appeal} />
			<Conversation appeal={appeal} />
			<PlayerEvidence evidence={appeal.evidence} />
			<PlayerHistory appeal={appeal} />
			<StaffNotes appeal={appeal} />
		</CaseColumns>
	);
}

/** Who sent it, and how it ended. */
function Facts({ appeal }: { appeal: AdminBanAppealDetail }) {
	const { addedBy, createdAt, decidedAt, decidedBy, decisionNote, player } =
		appeal;
	return (
		<dl className="grid gap-3 text-sm">
			<Fact label="Sent">
				<RelativeTime date={createdAt} withTitle />
				{addedBy ? ` · added by ${addedBy.name}` : " · by the player"}
			</Fact>
			<Fact label="Site role now">
				<RolePill role={player.role} />
			</Fact>
			{decidedAt ? (
				<Fact label="Decided">
					<RelativeTime date={decidedAt} withTitle />
					{decidedBy ? ` · by ${decidedBy.name}` : null}
				</Fact>
			) : null}
			{decisionNote ? (
				<Fact label="Staff reason" long>
					<span className="whitespace-pre-wrap">{decisionNote}</span>
				</Fact>
			) : null}
		</dl>
	);
}

/** The staff vote on the ban, to vote on right here. */
function StaffVote({ open, vote }: { open?: boolean; vote: BanAppealVote }) {
	const { data, error, isLoadingError, refetch } = useQuery(
		reviewQuery(vote.id)
	);
	return (
		<CaseSection
			actions={
				<Link
					className={`${CASE_LINK} text-brand-text text-sm`}
					href={reviewHref(vote.id)}
				>
					Vote page
				</Link>
			}
			title={vote.open ? "Staff vote is running" : "Staff vote ended"}
		>
			{/* Root ends the vote with the decision on the appeal. */}
			{data ? <BanVote review={data} root={false} votesOpen={open} /> : null}
			{isLoadingError ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load the vote"
				/>
			) : null}
			{data || isLoadingError ? null : <Skeleton className="h-40 rounded-xl" />}
		</CaseSection>
	);
}

function ReopenButton({ appeal }: { appeal: AdminBanAppealDetail }) {
	const reopen = useUpdateBanAppeal(appeal.number, () =>
		toast.success("Appeal reopened. The ban did not change.")
	);
	return (
		<Button
			busy={reopen.isPending}
			className="pointer-coarse:h-11 max-sm:h-11"
			onClick={() => reopen.mutate({ status: "reviewing" })}
			variant="secondary"
		>
			Reopen
		</Button>
	);
}

function DeleteButton({ appeal }: { appeal: AdminBanAppealDetail }) {
	const router = useRouter();
	const remove = useDeleteBanAppeal(appeal.number, () => {
		toast.success("Appeal deleted.");
		router.replace("/admin/ban-appeals");
	});
	return (
		<ReasonDialog
			confirmLabel="Delete appeal"
			description="The appeal, its conversation and its notes are removed for good. The ban stays as it is. Logged in the staff log."
			destructive
			onConfirm={(reason) => remove.mutateAsync({ reason })}
			title="Delete this appeal?"
			trigger={
				<Button
					busy={remove.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					variant="destructive"
				/>
			}
		>
			Delete
		</ReasonDialog>
	);
}
