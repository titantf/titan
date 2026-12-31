"use client";

import type { CardDesignerReview } from "@hype/contracts/card-designers";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatDate } from "@/components/admin/shared";
import { errorMessage, useSubmit } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";

const reviewKey = (n: number) => ["support", "card-designer", n] as const;

function AcceptDialog({
	number,
	onAccepted,
	onOpenChange,
	owner,
}: {
	number: number;
	onAccepted: (r: CardDesignerReview) => void;
	onOpenChange: (open: boolean) => void;
	owner: string;
}) {
	const accept = useSubmit(
		() =>
			api.post<CardDesignerReview>(
				`/api/support/admin/tickets/${number}/card-designer/accept`
			),
		{
			onSuccess: (r) => {
				onOpenChange(false);
				onAccepted(r);
			},
			success: `Accepted. ${owner} has the Card Designer title and the brief.`,
		}
	);
	return (
		<Dialog onOpenChange={onOpenChange} open>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Accept as card designer</DialogTitle>
					<DialogDescription>
						Gives {owner} the Card Designer title and replies on this ticket
						with the brief: card size, frame, rarity rules and the deadline. The
						ticket stays open so they can send their art here.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button
						onClick={() => onOpenChange(false)}
						type="button"
						variant="outline"
					>
						Cancel
					</Button>
					<Button
						busy={accept.isPending}
						onClick={() => accept.mutate(undefined)}
						type="button"
					>
						{accept.isPending ? "Accepting…" : "Accept and send the brief"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Staff panel on a "Card designer Application" ticket (#897): whether it was
 * accepted, and the explicit accept action that gives the title and posts the
 * brief. A rejected application cannot be accepted from here.
 */
export function CardDesignerReviewPanel({
	number,
	onAccepted,
	owner,
	rejected = false,
}: {
	number: number;
	/** After an accept, for what else shows the status. */
	onAccepted?: () => void;
	owner: string;
	/** Whether staff rejected the application. */
	rejected?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const client = useQueryClient();
	const router = useRouter();
	const query = useQuery({
		queryFn: () =>
			api.get<CardDesignerReview>(
				`/api/support/admin/tickets/${number}/card-designer`
			),
		queryKey: reviewKey(number),
		retry: false,
	});
	if (query.isPending) {
		return null;
	}
	if (query.isError) {
		const missing =
			query.error instanceof ApiError && query.error.status === 404;
		return (
			<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
				{missing
					? "No card designer application is linked to this ticket."
					: errorMessage(query.error)}
			</p>
		);
	}
	const review = query.data;
	const accepted = review.status === "accepted";
	const notAccepted = rejected
		? {
				hint: "To accept it after all, set its status back to Reviewing first.",
				status: "Rejected",
			}
		: {
				hint: "Check the portfolio link and concept below. To turn it down, reply and close the ticket.",
				status: "Pending",
			};
	const statusText = accepted ? "Accepted" : notAccepted.status;
	return (
		<section className="space-y-3 rounded-lg bg-tint p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<h2 className="font-medium text-sm">Card designer application</h2>
					<Badge variant={accepted ? "default" : "outline"}>{statusText}</Badge>
				</div>
				{accepted || rejected ? null : (
					<Button onClick={() => setOpen(true)} size="sm">
						Accept as card designer
					</Button>
				)}
			</div>
			{accepted ? (
				<p className="text-sm">
					Accepted by {review.acceptedBy?.name ?? "Unknown"} on{" "}
					{formatDate(review.acceptedAt)}. The brief is in the thread below.
				</p>
			) : (
				<p className="text-muted-foreground text-sm">{notAccepted.hint}</p>
			)}
			{open ? (
				<AcceptDialog
					number={number}
					onAccepted={(r) => {
						client.setQueryData(reviewKey(number), r);
						router.refresh();
						onAccepted?.();
					}}
					onOpenChange={setOpen}
					owner={owner}
				/>
			) : null}
		</section>
	);
}
