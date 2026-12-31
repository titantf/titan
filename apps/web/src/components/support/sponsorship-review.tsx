"use client";

import type { SponsorshipReview } from "@hype/contracts/creator";
import {
	CREATOR_HANDLE_HINT,
	CREATOR_HANDLE_PATTERN,
} from "@hype/contracts/creator-limits";
import { SPONSORSHIP_STATUS_TEXT } from "@hype/contracts/sponsorship-text";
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
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheckIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
	CreatorHandle,
	CreatorTagOrigin,
} from "@/components/admin/creator-tag-summary";
import { formatDate } from "@/components/admin/shared";
import { sponsorshipReviewKey } from "@/components/admin/sponsorships/use-sponsorships";
import { errorMessage, useSubmit } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";

function ApproveDialog({
	number,
	onApproved,
	onOpenChange,
	open,
	owner,
	review,
}: {
	number: number;
	onApproved: (r: SponsorshipReview) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	owner: string;
	review: SponsorshipReview;
}) {
	const [handle, setHandle] = useState(review.youtubeHandle);
	const approve = useSubmit(
		() =>
			api.post<SponsorshipReview>(
				`/api/support/admin/tickets/${number}/sponsorship/approve`,
				{ youtube: handle }
			),
		{
			onSuccess: (r) => {
				onOpenChange(false);
				onApproved(r);
			},
			success: (r) =>
				`Approved. ${owner} now has the YouTuber tag (@${r.youtubeHandle}).`,
		}
	);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<form
					className="grid gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						approve.mutate(undefined);
					}}
				>
					<DialogHeader>
						<DialogTitle>Approve sponsorship</DialogTitle>
						<DialogDescription>
							Marks this request approved and gives {owner} the YouTuber chat
							tag on our servers. Correct the handle first if it is wrong.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="sp-approve-handle">
							YouTube channel handle
						</FieldLabel>
						<Input
							autoComplete="off"
							id="sp-approve-handle"
							maxLength={129}
							onChange={(e) => setHandle(e.target.value)}
							pattern={CREATOR_HANDLE_PATTERN}
							placeholder="@TheirChannel"
							required
							title={CREATOR_HANDLE_HINT}
							value={handle}
						/>
						<FieldDescription>
							Steam account {review.steamId}. Logged in the staff log.
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={approve.isPending} type="submit">
							{approve.isPending ? "Approving…" : "Approve sponsorship"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="grid gap-1 sm:grid-cols-[10rem_1fr]">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="min-w-0 break-words">{children}</dd>
		</div>
	);
}

function Status({ review }: { review: SponsorshipReview }) {
	if (review.status === "approved") {
		return (
			<p className="text-sm">
				Approved by {review.approvedBy?.name ?? "Unknown"} on{" "}
				{formatDate(review.approvedAt)}.
			</p>
		);
	}
	if (!review.steamId) {
		return (
			<p className="rounded-lg bg-destructive/5 p-3 text-sm">
				This request was sent without a Steam account, so approving it cannot
				give a creator tag. Ask the player to sign in with Steam and send a new
				request.
			</p>
		);
	}
	return null;
}

/**
 * Staff panel on a "Sponsorship Request" ticket: the request, the player's
 * current creator tag and the explicit "Approve sponsorship" action. Closing
 * or reopening the ticket changes nothing here. Also on its page in
 * /admin/sponsorships, which refreshes itself through `onApproved`.
 */
export function SponsorshipReviewPanel({
	actions,
	brief = false,
	number,
	owner,
	onApproved,
}: {
	/** Beside Approve: how else to decide it. */
	actions?: ReactNode;
	/** The state, the video and the channel already stand beside it. */
	brief?: boolean;
	number: number;
	owner: string;
	onApproved?: () => void;
}) {
	const [open, setOpen] = useState(false);
	const client = useQueryClient();
	const query = useQuery({
		queryFn: () =>
			api.get<SponsorshipReview>(
				`/api/support/admin/tickets/${number}/sponsorship`
			),
		queryKey: sponsorshipReviewKey(number),
		retry: false,
	});
	if (query.isPending) {
		return null;
	}
	if (query.isError) {
		const missing =
			query.error instanceof ApiError && query.error.status === 404;
		return (
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-3">
				<p className="text-muted-foreground text-sm">
					{missing
						? "No sponsorship request is linked to this ticket."
						: errorMessage(query.error)}
				</p>
				{actions}
			</div>
		);
	}
	const review = query.data;
	const approved = review.status === "approved";
	return (
		<section className="space-y-3 rounded-lg bg-tint p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<h2 className="font-medium text-sm">Sponsorship request</h2>
					{brief ? null : (
						<Badge variant={approved ? "default" : "outline"}>
							{SPONSORSHIP_STATUS_TEXT[review.status]}
						</Badge>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					{actions}
					{approved ? null : (
						<Button
							disabled={!review.steamId}
							onClick={() => setOpen(true)}
							size="sm"
						>
							<BadgeCheckIcon />
							Approve sponsorship
						</Button>
					)}
				</div>
			</div>
			<dl className="grid gap-2 text-sm">
				{brief ? null : (
					<>
						<Row label="Video">
							<a
								className="text-primary underline-offset-4 hover:underline"
								href={review.link}
								rel="noopener noreferrer"
								target="_blank"
							>
								{review.link}
							</a>
						</Row>
						<Row label="YouTube channel">
							<CreatorHandle value={review.youtubeHandle} />
						</Row>
					</>
				)}
				<Row label="Steam account">
					{review.steamId ?? (
						<span className="text-destructive">none linked</span>
					)}
				</Row>
				{review.current ? (
					<Row label="Current tag">
						YouTube <CreatorHandle value={review.current.youtube} />, Twitch{" "}
						<CreatorHandle value={review.current.twitch} />
						<CreatorTagOrigin tag={review.current} />
					</Row>
				) : null}
			</dl>
			<Status review={review} />
			{open ? (
				<ApproveDialog
					number={number}
					onApproved={(r) => {
						client.setQueryData(sponsorshipReviewKey(number), r);
						onApproved?.();
					}}
					onOpenChange={setOpen}
					open
					owner={owner}
					review={review}
				/>
			) : null}
		</section>
	);
}
