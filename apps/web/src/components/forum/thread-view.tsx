"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useQuery } from "@tanstack/react-query";
import {
	BellIcon,
	BellOffIcon,
	BookmarkIcon,
	CodeIcon,
	FlagIcon,
	LinkIcon,
	LockIcon,
	PencilIcon,
	ShieldIcon,
	SmilePlusIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { lazy, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { PopIcon } from "@/components/core/micro/pop-icon";
import { BackLink } from "@/components/site/back-link";
import { RelativeTime } from "@/components/site/relative-time";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { AuthorChip } from "./author-chip";
import type { CommentsData } from "./comments";
import { ThreadComments } from "./comments";
import { EmotePicker } from "./emote-picker";
import { ForumMarkdown } from "./forum-markdown";
import { PollCard } from "./poll-card";
import { TagPill } from "./tag-pill";
import { Reactions, Stats } from "./thread-stats";
import type { ThreadDetail } from "./types";
import type { ThreadActions } from "./use-thread-actions";
import { threadKey, useThreadActions } from "./use-thread-actions";

export { threadKey } from "./use-thread-actions";

/* The moderators' Pinned / Locked menu loads on its first press. */
const loadModeration = () => import("./moderation-menu");
const ModerationMenu = lazy(() =>
	loadModeration().then((m) => ({ default: m.ModerationMenu }))
);
const preloadModeration = preloadChunk(loadModeration);
const MODERATION_TRIGGER = (
	<Button aria-label="Moderation" size="icon-sm" variant="ghost" />
);

function ThreadHeaderRow({
	detail,
	actions,
	source,
	setSource,
}: {
	detail: ThreadDetail;
	actions: ThreadActions;
	source: boolean;
	setSource: (update: (s: boolean) => boolean) => void;
}) {
	const { thread, viewer } = detail;
	const { id } = thread;
	const copyLink = () => {
		navigator.clipboard
			.writeText(`${window.location.origin}/forum/thread/${id}`)
			.then(() => toast.success("Link copied."))
			.catch(() => toast.error("Could not copy the link."));
	};
	return (
		<div className="flex flex-wrap items-center gap-3">
			<AuthorChip author={thread.author} size="md" />
			<span className="text-muted-foreground text-xs">
				{formatNumber(thread.author.posts)} posts ·{" "}
				<RelativeTime date={thread.createdAt} withTitle />
				{thread.editedAt ? " · edited" : ""}
			</span>
			<div className="ml-auto flex items-center gap-0.5">
				<Button
					aria-label="Copy thread link"
					onClick={copyLink}
					size="icon-sm"
					variant="ghost"
				>
					<LinkIcon />
				</Button>
				<Button
					aria-label="View source"
					aria-pressed={source}
					onClick={() => setSource((s) => !s)}
					size="icon-sm"
					variant={source ? "secondary" : "ghost"}
				>
					<CodeIcon />
				</Button>
				{viewer.signedIn && !viewer.isAuthor ? (
					<ReportContentDialog
						targetId={id}
						trigger={
							<Button
								aria-label="Report thread"
								size="icon-sm"
								variant="ghost"
							/>
						}
						type="forum_thread"
					>
						<FlagIcon />
					</ReportContentDialog>
				) : null}
				{viewer.canModerate ? (
					<LazyMenu
						popup={
							<ModerationMenu
								icon={<ShieldIcon />}
								locked={thread.locked}
								onChange={(patch) => actions.moderate.mutate(patch)}
								pinned={thread.pinned}
								trigger={MODERATION_TRIGGER}
							/>
						}
						preload={preloadModeration}
						trigger={MODERATION_TRIGGER}
					>
						<ShieldIcon />
					</LazyMenu>
				) : null}
				{viewer.canDelete ? (
					<ConfirmDialog
						confirmLabel="Delete"
						description="This thread will be removed and will no longer be available for viewing. Are you sure you want to continue?"
						destructive
						hold
						onConfirm={() => actions.remove.mutate()}
						title="Delete Thread"
						trigger={
							<Button
								aria-label="Delete thread"
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						<Trash2Icon />
					</ConfirmDialog>
				) : null}
			</div>
		</div>
	);
}

function ThreadFooterRow({
	detail,
	actions,
}: {
	detail: ThreadDetail;
	actions: ThreadActions;
}) {
	const { thread, viewer } = detail;
	const { id } = thread;
	const usedEmotes = new Set(detail.reactions.map((r) => r.emote.id));
	return (
		<div className="flex flex-wrap items-center gap-2">
			{thread.tags.map((t) => (
				<TagPill key={t.id} tag={t} />
			))}
			<div className="ml-auto flex items-center gap-1.5">
				{viewer.signedIn ? (
					<EmotePicker
						exclude={usedEmotes}
						onPick={(e) => actions.react.mutate(e.id)}
						trigger={<Button size="sm" variant="outline" />}
					>
						<SmilePlusIcon />
						React
					</EmotePicker>
				) : null}
				{viewer.signedIn ? (
					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									aria-label={viewer.subscribed ? "Unsubscribe" : "Subscribe"}
									aria-pressed={viewer.subscribed}
									disabled={actions.subscribe.isPending}
									onClick={() => actions.subscribe.mutate()}
									size="icon-sm"
									variant={viewer.subscribed ? "secondary" : "outline"}
								/>
							}
						>
							<PopIcon on={viewer.subscribed}>
								{viewer.subscribed ? <BellIcon /> : <BellOffIcon />}
							</PopIcon>
						</TooltipTrigger>
						<TooltipContent>
							{viewer.subscribed
								? "Unsubscribe and stop receiving notifications for new activity"
								: "Get notifications when there is new activity on this thread"}
						</TooltipContent>
					</Tooltip>
				) : null}
				{viewer.canEdit ? (
					<Button
						nativeButton={false}
						render={<Link href={`/forum/thread/${id}/edit` as Route} />}
						size="sm"
						variant="outline"
					>
						<PencilIcon />
						Edit
					</Button>
				) : null}
			</div>
		</div>
	);
}

/** Single thread view (legacy load_thread.php). */
export function ThreadView({
	initial,
	initialComments,
	initialSource = false,
}: {
	initial: ThreadDetail;
	initialComments: CommentsData;
	initialSource?: boolean;
}) {
	const { id } = initial.thread;
	const { data: detail } = useQuery({
		initialData: initial,
		queryFn: () => api.get<ThreadDetail>(`/api/forum/threads/${id}`),
		queryKey: threadKey(id),
		staleTime: 15_000,
	});
	const [source, setSource] = useState(initialSource);
	const actions = useThreadActions(detail);
	const viewed = useRef(false);
	const { thread, viewer } = detail;

	// Unique view (+5 trending) — legacy recorded it while rendering the thread.
	useEffect(() => {
		if (viewer.signedIn && !viewed.current && thread.deleted === 0) {
			viewed.current = true;
			api.post(`/api/forum/threads/${id}/view`).catch(() => undefined);
		}
	}, [viewer.signedIn, id, thread.deleted]);

	if (thread.deleted !== 0) {
		return (
			<Empty className="bg-card rounded-2xl">
				<EmptyHeader>
					<EmptyTitle>
						{thread.deleted === 1
							? "The author has deleted this thread."
							: "This thread was deleted by an administrator."}
					</EmptyTitle>
					<EmptyDescription>
						<Link
							className="underline underline-offset-2"
							href={"/forum" as Route}
						>
							Back to the forum
						</Link>
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<div className="space-y-6">
			<article className="space-y-4">
				<BackLink className="-mb-1" href={"/forum" as Route}>
					Forum
				</BackLink>
				<h1 className="font-display flex items-start gap-2 text-[clamp(1.75rem,8.6vw,2.5rem)] leading-[0.95] font-extrabold text-balance uppercase">
					{thread.pinned ? (
						<BookmarkIcon
							aria-label="Pinned"
							className="mt-1 size-6 shrink-0 fill-current"
						/>
					) : null}
					{thread.locked ? (
						<LockIcon aria-label="Locked" className="mt-1 size-6 shrink-0" />
					) : null}
					<span className="min-w-0 [overflow-wrap:anywhere]">
						{thread.title}
					</span>
				</h1>

				<ThreadHeaderRow
					actions={actions}
					detail={detail}
					setSource={setSource}
					source={source}
				/>
				{source ? (
					<pre className="bg-tint max-h-[32rem] overflow-auto rounded-xl p-4 font-sans text-sm break-words whitespace-pre-wrap">
						{thread.message}
					</pre>
				) : (
					<ForumMarkdown className="text-[15px]" html={thread.html} />
				)}

				<ThreadFooterRow actions={actions} detail={detail} />
				<Reactions
					onToggle={(emoteId) => actions.react.mutate(emoteId)}
					reactions={detail.reactions}
					signedIn={viewer.signedIn}
					threadId={id}
				/>
			</article>

			{detail.poll ? (
				<PollCard
					onVoted={(poll) => actions.setDetail((d) => ({ ...d, poll }))}
					poll={detail.poll}
					signedIn={viewer.signedIn}
					threadId={id}
				/>
			) : null}

			<Stats detail={detail} />

			<ThreadComments
				canComment={viewer.canComment}
				initial={initialComments}
				locked={thread.locked}
				onChanged={actions.refresh}
				signedIn={viewer.signedIn}
				threadId={id}
			/>
		</div>
	);
}
