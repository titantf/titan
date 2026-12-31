"use client";

import type { StaffBlogDraftRow } from "@hype/contracts/blog-drafts-schemas";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import Link from "next/link";
import { useId, useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { Panel } from "@/components/admin/kit/surface";
import { PostBanner } from "@/components/blog-drafts/post-banner";
import { ConfirmButton } from "@/components/core/confirm-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { Prose } from "@/components/site/prose";
import { QueryError } from "@/components/site/query-state";
import { blogHref } from "@/components/social/content-cards";

import { useDecidePost, useWriterPost } from "./queries";

function Author({ author }: Pick<StaffBlogDraftRow, "author">) {
	return (
		<Person
			avatar={author.avatar}
			id={author.id}
			name={author.name}
			size="sm"
			steamId={author.steamId}
		/>
	);
}

/** The whole text, and under it the decision: nobody decides on a title. */
function PostText({
	canDecide,
	post: row,
}: {
	canDecide: boolean;
	post: StaffBlogDraftRow;
}) {
	const { data: post, error, refetch } = useWriterPost(row);
	const decide = useDecidePost();
	if (error) {
		return (
			<QueryError
				className="bg-tint"
				error={error}
				onRetry={refetch}
				title="Couldn't load this post"
			/>
		);
	}
	if (!post) {
		return <Skeleton className="h-64" />;
	}
	return (
		<>
			<div className="space-y-4 rounded-lg bg-tint p-4 md:p-5">
				<PostBanner src={post.banner} />
				<Prose className="text-[15px]" html={post.html} />
			</div>
			{post.patchNumber ? (
				<p className="text-muted-foreground text-sm">
					Goes with patch {post.patchNumber}
				</p>
			) : null}
			{canDecide ? (
				<div className="flex flex-wrap justify-end gap-2">
					<ReasonDialog
						confirmLabel="Turn down"
						description={`${post.author.name} reads this reason. They can change the post and send it again.`}
						destructive
						onConfirm={(reason) => decide.mutateAsync({ post, reason })}
						title={`Turn down "${post.title}"?`}
						trigger={
							<Button
								busy={decide.isPending}
								className="pointer-coarse:h-11 max-sm:h-11"
								type="button"
								variant="secondary"
							/>
						}
					>
						Turn down
					</ReasonDialog>
					<ConfirmButton
						busy={decide.isPending}
						className="pointer-coarse:h-11 max-sm:h-11"
						confirmLabel="Publish"
						description={`It goes on the blog right away with ${post.author.name} as the author.`}
						onConfirm={() => decide.mutate({ post, reason: null })}
						size="default"
						title={`Publish "${post.title}"?`}
						variant="default"
					>
						Publish
					</ConfirmButton>
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					An admin publishes this post or turns it down.
				</p>
			)}
		</>
	);
}

/** A post that waits for a decision, closed until someone reads it. */
export function WaitingPost({
	canDecide,
	post,
}: {
	canDecide: boolean;
	post: StaffBlogDraftRow;
}) {
	const [open, setOpen] = useState(false);
	const textId = useId();
	return (
		<Panel className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="min-w-0 flex-1 basis-64 space-y-2">
					<h2 className="break-words font-semibold">{post.title}</h2>
					<Author author={post.author} />
				</div>
				<div className="text-muted-foreground text-xs">
					Sent
					<StaffTime date={post.submittedAt} />
				</div>
				<Button
					aria-controls={textId}
					aria-expanded={open}
					className="pointer-coarse:h-11 max-sm:h-11"
					onClick={() => setOpen(!open)}
					type="button"
					variant="secondary"
				>
					{open ? "Close" : "Read"}
				</Button>
			</div>
			<div className="space-y-4" hidden={!open} id={textId}>
				{open ? <PostText canDecide={canDecide} post={post} /> : null}
			</div>
		</Panel>
	);
}

/** A post staff published or turned down. */
export function DecidedPost({ post }: { post: StaffBlogDraftRow }) {
	return (
		<Panel className="grid gap-3 md:grid-cols-[minmax(0,1fr)_13rem]">
			<div className="min-w-0 space-y-2">
				<h2 className="break-words font-semibold">{post.title}</h2>
				{post.rejectReason ? (
					<p className="whitespace-pre-line break-words text-muted-foreground text-sm">
						{post.rejectReason}
					</p>
				) : null}
				{post.blogPostId ? (
					<Link
						className="inline-block rounded-md font-medium text-brand-text text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						href={blogHref(post.blogPostId)}
					>
						Read it on the blog
					</Link>
				) : null}
				{post.status === "published" && !post.blogPostId ? (
					<p className="text-muted-foreground text-sm">
						It was taken off the blog later.
					</p>
				) : null}
			</div>
			<div className="space-y-2 text-sm">
				<Author author={post.author} />
				<div className="text-muted-foreground text-xs">
					{post.decidedBy ? `Decided by ${post.decidedBy.name}` : "Decided"}
					<StaffTime date={post.decidedAt} />
				</div>
			</div>
		</Panel>
	);
}
