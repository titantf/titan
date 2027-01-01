"use client";

import type { ForumReplySort } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArchiveIcon,
	BookmarkIcon,
	CircleCheckIcon,
	LockIcon,
	PencilIcon,
	ShieldIcon,
	SmilePlusIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ActionsButton } from "@/components/core/actions-button";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { BackLink } from "@/components/site/back-link";
import { RelativeTime } from "@/components/site/relative-time";
import { RememberedList } from "@/components/site/remembered-list";
import { AwardBadges } from "@/components/social/award-mark";
import { EditedLabel } from "@/components/social/edit-history";
import { Reactions } from "@/components/social/reactions/reaction-chips";
import { useReactionTray } from "@/components/social/reactions/use-reaction-tray";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { TAP_AREA } from "@/lib/tap-area";
import { AuthorChip } from "./author-chip";
import { ThreadComments } from "./comments";
import type { CommentsData } from "./comments-query";
import { ForumMarkdown } from "./forum-markdown";
import { TagPill } from "./tag-pill";
import { ThreadInsightsSlot } from "./thread-insights-slot";
import { Stats } from "./thread-stats";
import type { ThreadDetail } from "./types";
import { UnreadJump } from "./unread-jump";
import { useReplyMarks } from "./use-reply-marks";
import type { SoughtReply } from "./use-sought-reply";
import {
	type ThreadActions,
	threadKey,
	useThreadActions,
} from "./use-thread-actions";

export { threadKey } from "./use-thread-actions";

/* A poll is in the page's HTML; only a thread that has one loads its code. */
const PollCard = dynamic(() =>
	import("./poll-card").then((module) => module.PollCard)
);

/* The same for the answer: most threads have none. */
const ThreadAnswer = dynamic(() =>
	import("./thread-answer").then((module) => module.ThreadAnswer)
);

/* Only a signed-in reader has it; its list and phone drawer are big. Its place
   is as large as the button, so the page below does not move (#1424). */
const NotifyLevelSelect = dynamic(
	() => import("./notify-level").then((module) => module.NotifyLevelSelect),
	{ loading: () => <span className="h-8 w-[134px] shrink-0" /> }
);

/* Copy link, View source, Report, Delete (#1415), loaded on the first press. */
const loadThreadMenu = () => import("./thread-menu");
const ThreadMenu = lazy(() =>
	loadThreadMenu().then((m) => ({ default: m.ThreadMenu }))
);
const preloadThreadMenu = preloadChunk(loadThreadMenu);
const THREAD_TRIGGER = (
	<ActionsButton className={TAP_AREA} label="Thread actions" size="icon-sm" />
);

/* Staff actions (#1172): a chunk of its own, loaded on the first press. */
const loadStaffMenu = () => import("./staff-thread-menu");
const StaffThreadMenu = lazy(() =>
	loadStaffMenu().then((m) => ({ default: m.StaffThreadMenu }))
);
const preloadStaffMenu = preloadChunk(loadStaffMenu);
const STAFF_TRIGGER = (
	<Button
		aria-label="Staff actions"
		className={cn("ml-1", TAP_AREA)}
		size="sm"
		variant="outline"
	/>
);
const STAFF_ICON = (
	<>
		<ShieldIcon />
		<span aria-hidden>Staff</span>
	</>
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
	return (
		<div className="flex flex-wrap items-center gap-3">
			<AuthorChip author={thread.author} size="md" />
			<span className="text-muted-foreground text-xs">
				<RelativeTime date={thread.createdAt} withTitle />
				{thread.editedAt ? (
					<>
						{" · "}
						<EditedLabel date={thread.editedAt} id={thread.id} type="thread" />
					</>
				) : null}
				{/* The author's total on the forum, not the replies here. */}
				{" · "}
				{countLabel(thread.author.posts, "post")} by the author
			</span>
			{/* Phones: 16px apart, so the 40px tap areas do not overlap. */}
			<div className="ml-auto flex items-center gap-0.5 max-md:gap-[16px]">
				<LazyMenu
					popup={
						<ThreadMenu
							actions={actions}
							detail={detail}
							setSource={setSource}
							source={source}
							trigger={THREAD_TRIGGER}
						/>
					}
					preload={preloadThreadMenu}
					trigger={THREAD_TRIGGER}
				/>
				{viewer.canModerate ? (
					<LazyMenu
						popup={
							<StaffThreadMenu
								actions={actions}
								detail={detail}
								icon={STAFF_ICON}
								trigger={STAFF_TRIGGER}
							/>
						}
						preload={preloadStaffMenu}
						trigger={STAFF_TRIGGER}
					>
						{STAFF_ICON}
					</LazyMenu>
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
	const { button, tray } = useReactionTray({
		groups: detail.reactions,
		id,
		onReact: actions.react.mutate,
	});
	return (
		<div className="flex flex-wrap items-center gap-2">
			{thread.tags.map((t) => (
				<TagPill key={t.id} tag={t} />
			))}
			<div className="ml-auto flex items-center gap-1.5">
				{viewer.canReact ? (
					<>
						<Button
							className={TAP_AREA}
							size="sm"
							variant="outline"
							{...button}
						>
							<SmilePlusIcon />
							React
						</Button>
						{tray}
					</>
				) : null}
				{viewer.notifyLevel ? (
					<NotifyLevelSelect
						level={viewer.notifyLevel}
						onChange={(level) => actions.notifyLevel.mutate(level)}
					/>
				) : null}
				{viewer.canEdit ? (
					<Button
						className={TAP_AREA}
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

/**
 * A read: the unique view (+5 trending) for a signed-in player, the author's
 * Insights (views once a reader a day, signed out too; #1213), and the end of
 * what was new to them (`hadNew`, #1231): the forum's lists drop the thread's
 * new replies, on Back too.
 */
function useThreadRead(id: string, visible: boolean, hadNew: boolean) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const viewed = useRef<boolean>(false);
	useEffect(() => {
		if (viewed.current || !visible) {
			return;
		}
		viewed.current = true;
		api
			.post(`/api/forum/threads/${id}/view`)
			.then(() => {
				if (hadNew) {
					queryClient.invalidateQueries({ queryKey: ["forum", "threads"] });
					router.refresh();
				}
			})
			.catch(() => undefined);
	}, [hadNew, id, queryClient, router, visible]);
}

/** Single thread view (legacy load_thread.php). */
export function ThreadView({
	initial,
	initialComments,
	initialSource = false,
	replySort,
}: {
	initial: ThreadDetail;
	initialComments: CommentsData;
	initialSource?: boolean;
	/** The order `initialComments` is in (`?sort=`, #1237). */
	replySort: ForumReplySort;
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
	const marks = useReplyMarks(detail);
	// As the page opened: this visit ends it for the next one (#1231).
	const [unread] = useState(initial.viewer.unread ?? null);
	const [sought, setSought] = useState<SoughtReply | null>(null);
	const [answeredAtFirst] = useState(Boolean(initial.answer));
	const { thread, viewer } = detail;
	useThreadRead(id, thread.deleted === 0, unread !== null);

	if (thread.deleted !== 0) {
		return (
			<Empty className="rounded-2xl bg-card">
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

	const answer = detail.answer ? (
		<ThreadAnswer answer={detail.answer} key={detail.answer.id} threadId={id} />
	) : null;

	return (
		<div className="space-y-6">
			<article className="space-y-4">
				<BackLink className="mb-5" href={"/forum" as Route}>
					Forum
				</BackLink>
				<h1 className="flex items-start gap-2 text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					{thread.pinned ? (
						<BookmarkIcon
							aria-label="Pinned"
							className="mt-1 size-6 shrink-0 fill-current"
						/>
					) : null}
					{thread.locked ? (
						<LockIcon aria-label="Locked" className="mt-1 size-6 shrink-0" />
					) : null}
					{thread.archived ? (
						<ArchiveIcon
							aria-label="Archived"
							className="mt-1 size-6 shrink-0"
						/>
					) : null}
					{detail.answer ? (
						<CircleCheckIcon
							aria-label="Solved"
							className="mt-1 size-6 shrink-0 text-success"
						/>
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
				{unread ? (
					<UnreadJump
						busy={sought !== null}
						onJump={setSought}
						unread={unread}
					/>
				) : null}
				{source ? (
					<pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-tint p-4 font-sans text-sm">
						{thread.message}
					</pre>
				) : (
					<ForumMarkdown className="text-[15px]" html={thread.html} />
				)}

				<AwardBadges
					address={`/api/forum/threads/${id}`}
					awards={thread.awards}
				/>
				<ThreadFooterRow actions={actions} detail={detail} />
				<Reactions
					canReact={Boolean(viewer.canReact)}
					id={id}
					onToggle={({ emote, mine }) =>
						actions.react.mutate({ emote, reacted: !mine })
					}
					reactions={detail.reactions}
				/>
			</article>

			{/* In the first HTML it just stands there (#2331). One that is marked
			    later waits alone for its code, and the page stays (#2081). */}
			{answeredAtFirst ? answer : <Suspense fallback={null}>{answer}</Suspense>}

			{detail.poll ? (
				<PollCard
					onFailed={actions.refresh}
					onVoted={(poll) => actions.setDetail((d) => ({ ...d, poll }))}
					poll={detail.poll}
					signedIn={viewer.signedIn}
					threadId={id}
				/>
			) : null}

			<ThreadInsightsSlot className="lg:hidden" detail={detail} />
			<Stats detail={detail} />

			<RememberedList choices="sort" className="block" name="forum-replies">
				<ThreadComments
					archived={thread.archived}
					canComment={viewer.canComment}
					canReact={Boolean(viewer.canReact)}
					initial={initialComments}
					locked={thread.locked}
					marks={marks}
					onChanged={actions.refresh}
					onSought={() => setSought(null)}
					signedIn={viewer.signedIn}
					sort={replySort}
					sought={sought}
					threadId={id}
				/>
			</RememberedList>
		</div>
	);
}
