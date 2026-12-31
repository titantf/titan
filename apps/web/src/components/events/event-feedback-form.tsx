"use client";

import type {
	EventFeedbackAnswer,
	EventFeedbackView,
} from "@hype/contracts/event-feedback";
import { EVENT_FEEDBACK_COMMENT_MAX } from "@hype/contracts/event-feedback-limits";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { draftKey } from "@/lib/form-draft";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

import { feedbackKey } from "./event-feedback-key";
import { StarInput } from "./star-input";

/** Rate the event, or change the rating while that is still possible. */
export function EventFeedbackForm({
	eventId,
	mine,
	until,
}: {
	eventId: string;
	mine: EventFeedbackAnswer | null;
	until: string | null;
}) {
	const commentId = useId();
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [rating, setRating] = useState(mine?.rating ?? 0);
	const [comment, setComment] = useState(mine?.comment ?? "");
	const { data: me } = useMe();
	// Unsent stars and words are there again after a refresh or Back.
	const clearDraft = useKeptDraft(
		draftKey("event-rating", me?.user.id, eventId),
		{ comment, rating },
		(kept) => {
			setRating(kept.rating);
			// The words staff took away do not come back from here.
			if (!mine?.commentRemoved) {
				setComment(kept.comment);
			}
		}
	);
	const save = useMutation({
		mutationFn: (body: { comment: string; rating: number }) =>
			api.put<EventFeedbackView>(`/api/events/${eventId}/feedback`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
			queryClient.invalidateQueries({ queryKey: feedbackKey(eventId) });
		},
		onSuccess: (view, sent) => {
			attempt.reset();
			if (rating === sent.rating && comment.trim() === sent.comment) {
				clearDraft();
			}
			// What was typed while the save ran stays.
			setComment((now) =>
				now.trim() === sent.comment ? (view.mine?.comment ?? "") : now
			);
			queryClient.setQueryData(feedbackKey(eventId), view);
			toast.success(mine ? "Rating saved" : "Thanks for your rating");
		},
	});
	const next = { comment: comment.trim(), rating };
	const changed = next.rating !== mine?.rating || next.comment !== mine.comment;
	return (
		<form
			className="space-y-4 rounded-2xl bg-card p-4"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate(next);
			}}
		>
			<StarInput label="Your rating" onChange={setRating} value={rating} />
			{mine?.commentRemoved ? (
				<p className="text-muted-foreground text-sm">
					Staff removed your comment. You can still change the stars.
				</p>
			) : (
				<Field>
					<FieldLabel htmlFor={commentId}>Comment (optional)</FieldLabel>
					<Textarea
						id={commentId}
						maxLength={EVENT_FEEDBACK_COMMENT_MAX}
						onChange={(e) => setComment(e.target.value)}
						rows={3}
						value={comment}
					/>
					<FieldDescription>
						Up to {EVENT_FEEDBACK_COMMENT_MAX} characters. Only the hosts and
						staff can read it, with your name.
					</FieldDescription>
				</Field>
			)}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-muted-foreground text-sm">
					{until ? `You can change it until ${formatDate(until)}.` : null}
				</p>
				<Button
					busy={save.isPending}
					className="h-11 px-5"
					disabled={rating === 0 || !changed}
					type="submit"
				>
					{mine ? "Save" : "Send rating"}
				</Button>
			</div>
		</form>
	);
}
