"use client";

import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { AuthorAvatar, profileHref } from "./author";
import { Comments } from "./comments";
import { POST_MAX_LENGTH } from "./composer";
import { errorToast } from "./feedback";
import { MarkdownEditor } from "./markdown-editor";
import { PostCard, postHref } from "./post-card";
import type { FeedPost, PostDetailResponse } from "./types";

function EditPost({ post }: { post: FeedPost }) {
	const router = useRouter();
	const [content, setContent] = useState(post.message);
	const save = useMutation({
		mutationFn: () => api.patch(`/api/social/posts/${post.id}`, { content }),
		onError: (error) => errorToast(error),
		onSuccess: () => {
			toast.success("Post updated");
			router.push(postHref(post.id));
			router.refresh();
		},
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle>Edit post</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<MarkdownEditor
					autoFocus
					maxLength={POST_MAX_LENGTH}
					onChange={setContent}
					rows={6}
					value={content}
				/>
				<div className="flex justify-end gap-2">
					<Button
						nativeButton={false}
						render={<Link href={postHref(post.id)} />}
						variant="ghost"
					>
						Cancel
					</Button>
					<Button
						disabled={!content.trim() || save.isPending}
						onClick={() => save.mutate()}
					>
						Save changes
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}

export function PostDetail({
	data,
	mode,
}: {
	data: PostDetailResponse;
	mode: "view" | "edit" | "source";
}) {
	const { post, participants } = data;
	const router = useRouter();
	const [commentCount, setCommentCount] = useState(post.commentCount);
	const canComment = post.deleted === 0;
	return (
		<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
			<div className="space-y-3">
				{mode === "source" ? (
					<Alert>
						<AlertDescription>
							Viewing the source of this post.{" "}
							<Link className="underline" href={postHref(post.id)}>
								Back to post
							</Link>
						</AlertDescription>
					</Alert>
				) : null}
				{mode === "edit" ? <EditPost post={post} /> : null}
				{mode === "source" ? (
					<pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border bg-muted p-3 font-mono text-xs">
						{post.message}
					</pre>
				) : null}
				{mode === "view" ? (
					<PostCard
						className="hover:bg-transparent"
						pageComments={{ count: commentCount }}
						post={post}
					/>
				) : null}
				{mode === "view" && post.kind === "user" && post.deleted === 0 ? (
					<Link
						className="block px-4 text-muted-foreground text-xs hover:underline"
						href={`/activity/${post.id}?source=1` as Route}
					>
						View source
					</Link>
				) : null}
				{mode === "view" && canComment ? (
					<div className="pt-5">
						<Comments
							layout="page"
							onCountChange={(d) => {
								setCommentCount((n) => Math.max(0, n + d));
								// The Commenters list beside it is drawn on the server.
								router.refresh();
							}}
							postAuthor={post.author}
							postId={post.id}
						/>
					</div>
				) : null}
			</div>
			<aside className="space-y-3">
				<Card size="sm">
					<CardHeader>
						<CardTitle>Likes</CardTitle>
					</CardHeader>
					<CardContent>
						{participants.likers.length === 0 ? (
							<p className="text-muted-foreground text-sm">No likes yet.</p>
						) : (
							<div className="flex flex-wrap gap-1.5">
								{participants.likers.map((u) => (
									<Link
										aria-label={u.name}
										href={profileHref(u.steamId)}
										key={u.id}
										prefetch={false}
										title={u.name}
									>
										<AuthorAvatar author={u} size="sm" />
									</Link>
								))}
							</div>
						)}
					</CardContent>
				</Card>
				<Card size="sm">
					<CardHeader>
						<CardTitle>Commenters</CardTitle>
					</CardHeader>
					<CardContent>
						{participants.commenters.length === 0 ? (
							<p className="text-muted-foreground text-sm">No comments yet.</p>
						) : (
							<ul className="space-y-1.5">
								{participants.commenters.map(({ user, count }) => (
									<li className="flex items-center gap-2" key={user.id}>
										<AuthorAvatar author={user} size="sm" />
										<Link
											className="truncate text-sm hover:underline"
											href={profileHref(user.steamId)}
											prefetch={false}
										>
											{user.name}
										</Link>
										{count > 1 ? (
											<Badge className="ml-auto" variant="secondary">
												{count}
											</Badge>
										) : null}
									</li>
								))}
							</ul>
						)}
					</CardContent>
				</Card>
			</aside>
		</div>
	);
}
