"use client";

import { MoreSkeleton } from "@/components/site/load-more";
// The comments under a trade, as on TF2 Outpost's trade page: who said what
// and when, oldest first, with the poster's own answers marked. Signed out
// the thread is read only and ends in the sign-in button.

import type { CursorPage } from "@hype/contracts/pagination";
import {
	commentBodySchema,
	type Listing,
	MAX_COMMENT_LENGTH,
	type TradeComment,
} from "@hype/contracts/tf2-trading";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Textarea } from "@hype/ui/components/textarea";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { FlagIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { SkeletonOf, useIsSample } from "@/components/site/skullet";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import {
	addTradeComment,
	deleteTradeComment,
	listTradeComments,
} from "@/lib/tf2/trading";
import { toast } from "@/lib/toast";

import { tradeHref } from "./outpost-address";
import { SAMPLE_COMMENTS } from "./outpost-sample";
import { ReportDialog } from "./report-dialog";
import { tradeError } from "./trade-errors";
import { TraderChip } from "./trader-chip";
import { OUTPOST_KEY, refreshTrades, rowsOf } from "./use-trades";

const commentsKey = (postId: string) =>
	[...OUTPOST_KEY, "comments", postId] as const;

function Comment({
	comment,
	meId,
	onDelete,
}: {
	comment: TradeComment;
	meId: string | null;
	onDelete: () => void;
}) {
	const [reporting, setReporting] = useState(false);
	const mine = meId !== null && comment.author.id === meId;
	return (
		<li className="space-y-1">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<TraderChip trader={comment.author} />
				{comment.byOwner ? (
					<span className="inline-flex h-5 items-center rounded-full bg-brand px-2 font-semibold text-brand-foreground text-xs">
						Poster
					</span>
				) : null}
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={comment.when}
					withTitle
				/>
				{comment.editedAt ? (
					<span className="text-muted-foreground text-xs">edited</span>
				) : null}
				<span className="ml-auto flex items-center gap-1">
					{mine ? (
						<Button
							aria-label="Delete your comment"
							onClick={onDelete}
							size="icon-xs"
							title="Delete"
							variant="ghost"
						>
							<Trash2Icon aria-hidden />
						</Button>
					) : null}
					{meId !== null && !mine ? (
						<Button
							aria-label={`Report the comment by ${comment.by}`}
							onClick={() => setReporting(true)}
							size="icon-xs"
							title="Report"
							variant="ghost"
						>
							<FlagIcon aria-hidden />
						</Button>
					) : null}
				</span>
			</div>
			<p className="whitespace-pre-line break-words pl-9 text-sm">
				{comment.body}
			</p>
			{reporting ? (
				<ReportDialog
					onOpenChange={setReporting}
					open={reporting}
					target={{
						commentId: comment.id,
						kind: "comment",
						postId: comment.postId,
					}}
				/>
			) : null}
		</li>
	);
}

function Composer({ postId }: { postId: string }) {
	const client = useQueryClient();
	const [body, setBody] = useState("");
	const [problem, setProblem] = useState("");
	const post = useMutation({
		mutationFn: (text: string) => addTradeComment(postId, text),
		onError: (error) =>
			setProblem(tradeError(error, "Couldn't post the comment.")),
		onSuccess: () => {
			setBody("");
			client.invalidateQueries({ queryKey: commentsKey(postId) });
			// The count on the trade's row follows.
			return refreshTrades(client);
		},
	});
	const submit = () => {
		const checked = commentBodySchema.safeParse(body);
		if (!checked.success) {
			setProblem(checked.error.issues[0]?.message ?? "Write a comment first.");
			return;
		}
		setProblem("");
		post.mutate(checked.data);
	};
	const problemId = `comment-problem-${postId}`;
	return (
		<form
			className="space-y-2"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<Textarea
				aria-describedby={problem ? problemId : undefined}
				aria-invalid={problem ? true : undefined}
				aria-label="Your comment"
				maxLength={MAX_COMMENT_LENGTH}
				onChange={(event) => setBody(event.target.value)}
				placeholder="Write a comment"
				rows={2}
				value={body}
			/>
			{problem ? (
				<p className="text-destructive text-sm" id={problemId} role="alert">
					{problem}
				</p>
			) : null}
			<Button disabled={post.isPending || !body.trim()} size="sm" type="submit">
				Post comment
			</Button>
		</form>
	);
}

export function TradeThread({
	id,
	listing,
	meId,
}: {
	/** The id the count button points at. */
	id: string;
	listing: Listing;
	meId: string | null;
}) {
	const client = useQueryClient();
	// A trade drawn as a skeleton's sample reads no comments.
	const sample = useIsSample();
	const query = useInfiniteQuery({
		enabled: !sample,
		getNextPageParam: (last: CursorPage<TradeComment>) => last.nextCursor,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			listTradeComments(listing.id, pageParam ?? undefined),
		queryKey: commentsKey(listing.id),
	});
	const remove = useMutation({
		mutationFn: (commentId: string) =>
			deleteTradeComment(listing.id, commentId),
		onError: (error) =>
			toast.error(tradeError(error, "Couldn't delete the comment.")),
		onSuccess: () => {
			client.invalidateQueries({ queryKey: commentsKey(listing.id) });
			return refreshTrades(client);
		},
	});
	const comments = rowsOf(query.data);
	const open = listing.status !== "closed";

	return (
		<div className="space-y-4 rounded-lg bg-muted/50 p-3 sm:p-4" id={id}>
			{query.error ? (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load the comments"
				/>
			) : null}
			{query.isPending || comments.length > 0 ? (
				<SkeletonOf
					data={query.isPending ? null : comments}
					label="Loading the comments"
					sample={SAMPLE_COMMENTS}
				>
					{(rows) => (
						<ol className="space-y-4">
							{rows.map((comment) => (
								<Comment
									comment={comment}
									key={comment.id}
									meId={meId}
									onDelete={() => remove.mutate(comment.id)}
								/>
							))}
						</ol>
					)}
				</SkeletonOf>
			) : null}
			{query.isFetchingNextPage ? (
				<MoreSkeleton
					className="h-14 rounded-lg"
					label="Loading later comments"
				/>
			) : null}
			{query.hasNextPage && !query.isFetchingNextPage ? (
				<Button
					onClick={() => query.fetchNextPage()}
					size="sm"
					variant="secondary"
				>
					Later comments
				</Button>
			) : null}
			{open && meId !== null ? <Composer postId={listing.id} /> : null}
			{open && meId === null ? (
				<a
					className={buttonVariants({ size: "sm" })}
					href={steamSignInUrl(tradeHref(listing.id))}
				>
					Sign in to comment
				</a>
			) : null}
		</div>
	);
}
