"use client";

// What staff decide on a mission sent in (titantf/titan#1490, #1531). Mods ask
// for changes or decline; admins also accept it and test it on a server. It
// stands on the staff page and on the mission's Workshop page, and loads the
// submission itself.
import { hasRole } from "@hype/auth/role-rank";
import type { MissionSubmissionDetail } from "@hype/contracts/mission-submissions";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { MessageSquareIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";

import { ApproveDialog } from "./approve-dialog";
import {
	useAskChanges,
	useDecline,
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

/** The buttons the viewer's role has, or why there is nothing to decide. */
export function ReviewActions({
	admin,
	detail,
	onChanged,
	onSaved,
}: {
	/** Accepts and tests; a mod does not. */
	admin: boolean;
	detail: MissionSubmissionDetail;
	onChanged: () => void;
	/** The mission went into mission pools. */
	onSaved: (result: PoolResult) => void;
}) {
	const ask = useAskChanges(detail.id, onChanged);
	const decline = useDecline(detail.id, onChanged);
	const { result, version } = detail;
	if (result !== "pending") {
		return (
			<p className="text-muted-foreground text-sm">{DECIDED_TEXT[result]}</p>
		);
	}
	const busy = ask.isPending || decline.isPending;
	const saved = (where: PoolResult) => {
		onSaved(where);
		onChanged();
	};
	return (
		<div className="grid gap-2">
			{admin ? (
				<>
					{/* A newer version starts these over, with nothing picked. */}
					<ApproveDialog
						detail={detail}
						disabled={busy}
						key={`accept-${version}`}
						onDone={saved}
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
					Admins accept missions and test them on a server.
				</p>
			)}
			<ReasonDialog
				confirmLabel="Send to the maker"
				description="The maker reads this and can send in a new version."
				onConfirm={(reason) => ask.mutate({ reason, version })}
				title="Ask for changes"
				trigger={
					<Button className="w-full" disabled={busy} variant="outline" />
				}
			>
				<MessageSquareIcon aria-hidden />
				Ask for changes
			</ReasonDialog>
			<ReasonDialog
				confirmLabel="Decline"
				description="The mission is closed. The maker reads your reason."
				destructive
				onConfirm={(reason) => decline.mutate({ reason, version })}
				title="Decline this mission?"
				trigger={<Button className="w-full" disabled={busy} variant="ghost" />}
			>
				<XIcon aria-hidden />
				Decline
			</ReasonDialog>
		</div>
	);
}

export function MissionReviewActions({
	onChanged,
	submissionId,
}: {
	onChanged: () => void;
	submissionId: string;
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
