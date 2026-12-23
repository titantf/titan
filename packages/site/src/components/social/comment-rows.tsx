// The short forms of a comment row: still posting, folded after a report
// (#201), removed, and the link to the replies that are not shown (#1416).
import { cn } from "@hype/ui/lib/utils";
import { EllipsisVerticalIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ReportedNotice } from "@/components/support/reported-fold";
import { splitPictures } from "@/lib/picture-attachments";
import { AuthorAvatar, AuthorLine } from "./author";
import type { ShowLevel } from "./author-level";
import { type CommentsLayout, ROW_LOOK } from "./comment-layout";
import { PostRow } from "./post-row";
import type { FeedComment } from "./types";

/** A comment on its way: its words as they were typed, its pictures below. */
export function PendingMessage({ message }: { message: string }) {
	const { text, urls } = splitPictures(message);
	return (
		<>
			{text ? (
				<p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{text}</p>
			) : null}
			{urls.length > 0 ? (
				<div className="mt-1.5 flex flex-wrap gap-2">
					{urls.map((url) => (
						// biome-ignore lint/performance/noImgElement: the player's own upload, shown for a moment
						<img
							alt=""
							className="size-24 rounded-xl bg-muted object-cover"
							height={96}
							key={url}
							src={url}
							width={96}
						/>
					))}
				</div>
			) : null}
		</>
	);
}

/** A comment still posting (optimistic), dimmed. */
export function PendingRow({
	comment,
	layout,
	showLevel,
}: {
	comment: FeedComment;
	layout: CommentsLayout;
	showLevel?: ShowLevel;
}) {
	const look = ROW_LOOK[layout];
	return (
		<li
			aria-busy="true"
			className={cn("opacity-60", look.padding)}
			data-comment=""
			data-comment-id={comment.id}
		>
			<PostRow
				avatar={<AuthorAvatar author={comment.author} {...look.avatar} />}
				heading={<AuthorLine author={comment.author} showLevel={showLevel} />}
				when="Posting…"
			>
				<PendingMessage message={comment.message} />
			</PostRow>
		</li>
	);
}

/** A reported comment folded until "Show anyway" (#201). */
export function FoldedRow({
	avatar,
	id,
	layout,
	onShow,
	reason,
	threaded,
}: {
	avatar: ReactNode;
	id: string;
	layout: CommentsLayout;
	onShow: () => void;
	reason: Parameters<typeof ReportedNotice>[0]["reason"];
	threaded: boolean;
}) {
	const look = ROW_LOOK[layout];
	return (
		<li
			className={cn("scroll-mt-24", look.padding)}
			data-comment=""
			data-comment-id={id}
			id={`comment-${id}`}
		>
			<PostRow
				avatar={avatar}
				heading={<ReportedNotice onShow={onShow} reason={reason} />}
				lineClassName={threaded ? look.line : undefined}
			/>
		</li>
	);
}

/** Stands where a removed comment was, between what it answered and its replies. */
export function RemovedRow() {
	const look = ROW_LOOK.page;
	return (
		<li className={look.padding}>
			<p className="rounded-xl bg-muted/50 px-4 py-2.5 text-muted-foreground text-sm">
				This comment was deleted.
			</p>
		</li>
	);
}

/** The end of a shown conversation: a link to the page with the rest of it. */
export function MoreRepliesRow({
	href,
	label,
	layout,
	onOpen,
}: {
	href: Route;
	label: string;
	layout: CommentsLayout;
	onOpen: () => void;
}) {
	const look = ROW_LOOK[layout];
	return (
		<li className={cn("flex items-center gap-3", look.padding, "py-0")}>
			<span
				aria-hidden="true"
				className={cn(
					"flex shrink-0 justify-center text-foreground/30",
					look.avatarWidth
				)}
			>
				<EllipsisVerticalIcon className="size-4" />
			</span>
			<Link
				className="flex min-h-11 items-center rounded-md font-semibold text-[13px] text-brand-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				data-more-replies=""
				href={href}
				onClick={onOpen}
			>
				{label}
			</Link>
		</li>
	);
}
