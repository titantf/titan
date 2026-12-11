"use client";

import type { ArticleStatus, Votes } from "@hype/contracts/support";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	FrownIcon,
	MehIcon,
	PencilIcon,
	RotateCcwIcon,
	SmileIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useSubmit } from "./use-submit";

const OPTIONS = [
	{ icon: SmileIcon, label: "Good", value: 1 },
	{ icon: MehIcon, label: "Fair", value: 2 },
	{ icon: FrownIcon, label: "Bad", value: 0 },
] as const;

/** "Was this page helpful?" — one vote per user, changeable. */
export function ArticleVote({
	number,
	initialVotes,
	initialMyVote,
}: {
	number: number;
	initialVotes: Votes;
	initialMyVote: number | null;
}) {
	const { data: me } = useMe();
	const [votes, setVotes] = useState(initialVotes);
	const [myVote, setMyVote] = useState(initialMyVote);
	const vote = useSubmit(
		(response: 0 | 1 | 2) =>
			api.put<{ myVote: number; votes: Votes }>(
				`/api/support/help/articles/${number}/vote`,
				{ response }
			),
		{
			onSuccess: (r) => {
				setVotes(r.votes);
				setMyVote(r.myVote);
			},
			success: "Thank you for your feedback!",
		}
	);
	return (
		<div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
			<div className="text-sm">
				<div className="font-medium">Was this page helpful?</div>
				<div className="text-muted-foreground text-xs">
					{votes.total > 0
						? `${votes.yesPercent}% of ${votes.total} people said yes.`
						: "Nobody has responded yet."}
				</div>
			</div>
			<div className="flex gap-1">
				{OPTIONS.map((o) => (
					<Button
						aria-label={o.label}
						aria-pressed={myVote === o.value}
						className={cn(myVote === o.value && "bg-muted")}
						disabled={!me || vote.isPending}
						key={o.value}
						onClick={() => vote.mutate(o.value)}
						size="sm"
						title={me ? o.label : "Sign in to vote"}
						variant="outline"
					>
						<o.icon /> {o.label}
					</Button>
				))}
			</div>
		</div>
	);
}

/** Staff controls: Edit + Approve/Reject (pending), Delete (published), Restore (rejected). */
export function ArticleModeration({
	number,
	status,
}: {
	number: number;
	status: ArticleStatus;
}) {
	const router = useRouter();
	const moderate = useSubmit(
		(v: { action: "approve" | "reject" | "restore"; reason?: string }) =>
			api.post(`/api/support/help/articles/${number}/moderate`, v),
		{
			onSuccess: () => router.refresh(),
			success: "The article was successfully updated.",
		}
	);
	return (
		<div className="flex flex-wrap gap-2">
			<Link
				className={buttonVariants({ size: "sm", variant: "outline" })}
				href={`/help/article/${number}/edit` as Route}
			>
				<PencilIcon /> Edit
			</Link>
			{status === "pending" ? (
				<>
					<Button
						disabled={moderate.isPending}
						onClick={() => moderate.mutate({ action: "approve" })}
						size="sm"
					>
						<CheckIcon /> Approve
					</Button>
					<ReasonDialog
						confirmLabel="Reject"
						description="The author is notified with your reason."
						destructive
						onConfirm={(reason) =>
							moderate.mutate({ action: "reject", reason })
						}
						title={`Reject article #${number}?`}
						trigger={
							<Button
								disabled={moderate.isPending}
								size="sm"
								variant="destructive"
							/>
						}
					>
						<Trash2Icon /> Reject
					</ReasonDialog>
				</>
			) : null}
			{status === "published" ? (
				<ReasonDialog
					confirmLabel="Delete"
					description="The article is hidden (it can be restored) and the author is notified."
					destructive
					onConfirm={(reason) => moderate.mutate({ action: "reject", reason })}
					title={`Delete article #${number}?`}
					trigger={
						<Button
							disabled={moderate.isPending}
							size="sm"
							variant="destructive"
						/>
					}
				>
					<Trash2Icon /> Delete
				</ReasonDialog>
			) : null}
			{status === "rejected" ? (
				<Button
					disabled={moderate.isPending}
					onClick={() => moderate.mutate({ action: "restore" })}
					size="sm"
				>
					<RotateCcwIcon /> Restore
				</Button>
			) : null}
		</div>
	);
}
