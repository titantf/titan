"use client";

import type {
	EventFeedbackComment,
	EventFeedbackSummary,
} from "@hype/contracts/event-feedback";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { StarIcon } from "lucide-react";

import { toastError } from "@/components/commerce/use-api-error";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { formatStars, ratingLabel } from "@/components/map-db/shared/format";
import { Stars } from "@/components/map-db/shared/stars";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";
import {
	countLabel,
	formatDate,
	formatNumber,
	percentShares,
} from "@/lib/format";
import { toast } from "@/lib/toast";

import { feedbackKey } from "./event-feedback-key";

/** How many players gave each number of stars, 5 stars first. */
function Spread({ spread }: { spread: number[] }) {
	const shares = percentShares(spread);
	const rows = spread
		.map((count, i) => ({ count, share: shares[i], stars: i + 1 }))
		.reverse();
	return (
		<ul aria-label="Ratings by stars" className="space-y-1.5">
			{rows.map(({ count, share, stars }) => (
				<li
					className="grid grid-cols-[2.5rem_1fr_3.5rem] items-center gap-2 text-sm"
					key={stars}
				>
					<span className="flex items-center gap-1 tabular-nums">
						{stars}
						<StarIcon
							aria-hidden
							className="size-3 fill-current text-muted-foreground"
						/>
						<span className="sr-only">{stars === 1 ? "star" : "stars"}</span>
					</span>
					<span
						aria-hidden
						className="h-2 overflow-hidden rounded-full bg-tint-strong"
					>
						<span
							className="block h-full rounded-full bg-brand"
							style={{ width: `${share}%` }}
						/>
					</span>
					<span className="text-right text-muted-foreground tabular-nums">
						<Num value={count} />
					</span>
				</li>
			))}
		</ul>
	);
}

/** One comment; staff can take it off with a reason. */
function CommentRow({
	canRemove,
	eventId,
	row,
}: {
	canRemove: boolean;
	eventId: string;
	row: EventFeedbackComment;
}) {
	const queryClient = useQueryClient();
	const readAgain = () =>
		queryClient.invalidateQueries({ queryKey: feedbackKey(eventId) });
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/events/${eventId}/feedback/${row.id}/remove`, { reason }),
		onError: (error) => {
			toastError(error);
			readAgain();
		},
		onSuccess: () => {
			toast.success("Comment removed");
			readAgain();
		},
	});
	return (
		<li className="space-y-1.5 rounded-lg bg-tint p-3">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
				{row.author ? (
					<PlayerLink
						className="min-w-0 truncate font-semibold hover:underline"
						steamId={row.author.steamId}
					>
						{row.author.name}
					</PlayerLink>
				) : (
					<span className="font-semibold">Deleted player</span>
				)}
				<Stars
					label={countLabel(row.rating, "star")}
					size="sm"
					value={row.rating}
				/>
				<span className="text-muted-foreground text-xs">
					{formatDate(row.createdAt)}
				</span>
			</div>
			<p className="whitespace-pre-wrap break-words text-sm">{row.comment}</p>
			{canRemove ? (
				<ReasonDialog
					confirmLabel="Remove"
					description="The comment is gone for good. The player's stars stay."
					destructive
					onConfirm={(reason) => remove.mutateAsync(reason)}
					title="Remove this comment?"
					trigger={
						<Button
							busy={remove.isPending}
							className="h-11"
							variant="outline"
						/>
					}
				>
					Remove
				</ReasonDialog>
			) : null}
		</li>
	);
}

/** What the hosts and staff read: average, count, spread and comments. */
export function EventFeedbackSummaryCard({
	eventId,
	open,
	summary,
}: {
	eventId: string;
	/** Players can still rate the event. */
	open: boolean;
	summary: EventFeedbackSummary;
}) {
	const { average, canRemove, commentCount, comments, count, spread } = summary;
	if (count === 0) {
		return (
			<p className="rounded-2xl bg-card p-4 text-muted-foreground text-sm">
				{open
					? "No ratings yet. Players who took part can rate the event on this page."
					: "Nobody rated this event."}
			</p>
		);
	}
	return (
		<div className="space-y-4 rounded-2xl bg-card p-4">
			<div className="grid items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8">
				<div className="space-y-1.5">
					<p className="font-display font-extrabold text-4xl uppercase tabular-nums leading-none">
						{formatStars(average)}
					</p>
					<Stars label={ratingLabel({ average, count })} value={average} />
					<p className="text-muted-foreground text-sm">
						{countLabel(count, "rating")}
					</p>
				</div>
				<Spread spread={spread} />
			</div>
			{comments.length > 0 ? (
				<ul className="space-y-2">
					{comments.map((row) => (
						<CommentRow
							canRemove={canRemove}
							eventId={eventId}
							key={row.id}
							row={row}
						/>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">Nobody left a comment.</p>
			)}
			{commentCount > comments.length ? (
				<p className="text-muted-foreground text-sm">
					The latest {formatNumber(comments.length)} of{" "}
					{formatNumber(commentCount)} comments.
				</p>
			) : null}
			<p className="text-muted-foreground text-sm">
				Only the hosts and staff see this.
			</p>
		</div>
	);
}
