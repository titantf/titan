"use client";

// What staff do with a mission sent in (titantf/titan#1490, #1531). A staff
// vote accepts or declines it (#1824). Mods ask for changes; admins also set
// where it plays and test it on a server. Its maker does none of it. It stands
// on the staff page and on the mission's Workshop page, and loads the
// submission itself.
import { hasRole } from "@hype/auth/role-rank";
import type { MissionSubmissionDetail } from "@hype/contracts/mission-submissions";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { MessageSquareIcon, VoteIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { workshopReviewHref } from "@/components/admin/workshop-reviews/workshop-reviews-nav";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";

import { ApproveDialog } from "./approve-dialog";
import {
	useAskChanges,
	useMissionTargets,
	useSubmission,
} from "./submission-queries";
import {
	DECIDED_TEXT,
	type PoolResult,
	resultLines,
	submissionHref,
} from "./submission-text";
import { TestDialog } from "./test-dialog";

/** Where the mission was just saved; it stays until the page is left. */
function SavedNote({ result }: { result: PoolResult }) {
	const targets = useMissionTargets(true);
	return (
		<div className="rounded-lg bg-success/12 p-3 text-sm" role="status">
			<ul className="grid gap-1">
				{resultLines(result, targets.data ?? []).map((line) => (
					<li className="wrap-anywhere" key={line}>
						{line}
					</li>
				))}
			</ul>
		</div>
	);
}

/** The buttons the viewer's role has, or why there is nothing to do. */
export function ReviewActions({
	admin,
	detail,
	onChanged,
	onSaved,
	own,
	voteHere = false,
}: {
	/** Sets where it plays and tests it; a mod does not. */
	admin: boolean;
	detail: MissionSubmissionDetail;
	onChanged: () => void;
	/** The mission went into mission pools. */
	onSaved: (result: PoolResult) => void;
	/** The viewer made it. */
	own: boolean;
	/** The staff vote is on the same page, so nothing links to it. */
	voteHere?: boolean;
}) {
	const ask = useAskChanges(detail.id, onChanged);
	const { result, staffReviewId, version } = detail;
	if (result !== "pending") {
		return (
			<p className="text-muted-foreground text-sm">{DECIDED_TEXT[result]}</p>
		);
	}
	const vote =
		staffReviewId && !voteHere ? (
			<Button
				className="w-full"
				nativeButton={false}
				render={<Link href={workshopReviewHref(staffReviewId)} />}
			>
				<VoteIcon aria-hidden />
				Open the staff vote
			</Button>
		) : null;
	if (own && voteHere) {
		// The vote says so itself.
		return null;
	}
	if (own) {
		return (
			<div className="grid gap-2">
				{vote}
				<p className="text-muted-foreground text-sm">
					You made this mission, so other staff decide on it.
				</p>
			</div>
		);
	}
	const busy = ask.isPending;
	const saved = (where: PoolResult) => {
		onSaved(where);
		onChanged();
	};
	return (
		<div className="grid gap-2">
			{vote}
			{admin ? (
				<>
					{/* A newer version starts these over, with nothing picked. */}
					<ApproveDialog
						detail={detail}
						disabled={busy}
						key={`places-${version}`}
					/>
					<TestDialog
						detail={detail}
						disabled={busy}
						key={`test-${version}`}
						onDone={saved}
					/>
				</>
			) : (
				<p className="text-muted-foreground text-sm">
					Admins set where a mission plays and test it on a server.
				</p>
			)}
			<ReasonDialog
				confirmLabel="Send to the maker"
				description="The maker reads this and can send in a new version."
				onConfirm={(reason) => ask.mutateAsync({ reason, version })}
				title="Ask for changes"
				trigger={<Button busy={busy} className="w-full" variant="outline" />}
			>
				<MessageSquareIcon aria-hidden />
				Ask for changes
			</ReasonDialog>
		</div>
	);
}

export function MissionReviewActions({
	onChanged,
	submissionId,
	voteHere,
}: {
	onChanged: () => void;
	submissionId: string;
	/** The staff vote is on the same page. */
	voteHere?: boolean;
}) {
	const { data: me } = useMe();
	const query = useSubmission(submissionId);
	const href = submissionHref(submissionId);
	const onStaffPage = usePathname() === href;
	const [saved, setSaved] = useState<PoolResult | null>(null);

	if (query.data) {
		return (
			<div className="grid gap-3">
				{saved ? <SavedNote result={saved} /> : null}
				<ReviewActions
					admin={hasRole(roleOf(me), "admin")}
					detail={query.data}
					onChanged={onChanged}
					onSaved={setSaved}
					own={me?.user.id === query.data.maker.id}
					voteHere={voteHere}
				/>
				{onStaffPage ? null : (
					<Link
						className="text-muted-foreground text-sm underline underline-offset-4"
						href={href}
					>
						Mission file and servers
					</Link>
				)}
			</div>
		);
	}
	if (query.isError) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the review"
			/>
		);
	}
	return (
		<div aria-busy="true" className="grid gap-2">
			<span className="sr-only">Loading the review</span>
			<Skeleton className="h-9 rounded-lg" />
			<Skeleton className="h-9 rounded-lg" />
			<Skeleton className="h-9 rounded-lg" />
		</div>
	);
}
