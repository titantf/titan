import { Button } from "@hype/ui/components/button";
import { SheetBody, SheetFooter } from "@hype/ui/components/sheet-parts";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { ComposerReply } from "@/components/composer/composer-context";
import type { CommentsLayout } from "./comment-layout";
import { POST_COMMENTS_ID } from "./post-href";

/** Said where nobody has commented yet. */
export function NoComments({ layout }: { layout: CommentsLayout }) {
	if (layout === "page") {
		return null; // The comment box is the invitation there.
	}
	return (
		<p
			className={cn(
				"text-muted-foreground",
				layout === "sheet" ? "px-4 py-8 text-center text-sm" : "py-1 text-xs"
			)}
		>
			No comments yet.
		</p>
	);
}

/** Above a list that starts with the newest page of a long conversation. */
export function OlderComments({
	loading,
	onLoad,
}: {
	loading: boolean;
	onLoad: () => void;
}) {
	return (
		<div className="flex justify-center py-2">
			<Button disabled={loading} onClick={onLoad} size="sm" variant="outline">
				{loading ? "Loading…" : "Show older comments"}
			</Button>
		</div>
	);
}

/** Where the comments and their composer go in each layout. */
export function CommentsFrame({
	composer,
	floats,
	layout,
	list,
	more,
	shownCount,
	title,
}: {
	composer: ReactNode;
	/** The composer is the floating one at the bottom of the page. */
	floats: boolean;
	layout: CommentsLayout;
	list: ReactNode;
	/** Older ones are not in the list yet. */
	more: boolean;
	shownCount: number;
	title: string;
}) {
	if (layout === "sheet") {
		return (
			<>
				<SheetBody>{list}</SheetBody>
				<SheetFooter>{composer}</SheetFooter>
			</>
		);
	}
	if (layout !== "page") {
		return (
			<div className="space-y-2">
				{list}
				{composer}
			</div>
		);
	}
	// Without the bar the box is under the heading, on the same side edges.
	const placed = floats ? (
		<ComposerReply>{composer}</ComposerReply>
	) : (
		<div className="px-4 pt-3 pb-1">{composer}</div>
	);
	// Its own section under the post, like replies under a post on X: a
	// heading with the count, then the thread.
	return (
		<section
			aria-labelledby={`${POST_COMMENTS_ID}-title`}
			className="scroll-mt-24"
			id={POST_COMMENTS_ID}
		>
			<h2
				className="flex items-baseline gap-2 px-4 font-bold text-lg"
				id={`${POST_COMMENTS_ID}-title`}
			>
				{title}
				{shownCount > 0 ? (
					<span className="font-semibold text-muted-foreground text-sm tabular-nums">
						{shownCount}
						{more ? "+" : null}
					</span>
				) : null}
			</h2>
			{placed}
			{/* No comments: no room for them above the reply box either. */}
			<div className="mt-1 empty:hidden">{list}</div>
		</section>
	);
}
