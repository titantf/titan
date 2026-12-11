import { Skeleton } from "@hype/ui/components/skeleton";

import { SkeletonList } from "@/components/site/query-state";

/** Header + table placeholder for the LFG, couples and emotes pages. */
export function TablePageSkeleton({ rows = 8 }: { rows?: number }) {
	return (
		<div className="space-y-4">
			<div className="space-y-2 pb-4">
				<Skeleton className="h-6 w-48" />
				<Skeleton className="h-4 w-72" />
			</div>
			<div className="space-y-2 rounded-lg border p-3">
				<SkeletonList className="h-10 w-full" count={rows} />
			</div>
		</div>
	);
}

/**
 * The chat page is an app view: exactly one window tall, so the page itself
 * never scrolls and only the panes inside it do. `--shell-chrome` (site
 * layout) is what the phone's bottom bar and the safe areas take, and
 * `--page-top` is the gap <main> keeps above every page. `dvh` follows a
 * phone's address bar as it hides. The clip is a guard: nothing a pane
 * holds may make the page taller than the window.
 */
export const CHAT_VIEW =
	"flex h-[calc(100dvh-var(--shell-chrome,0rem)-var(--page-top,0rem))] min-h-0 gap-3 overflow-y-clip md:pb-3";

/**
 * A channel open on a phone fills the screen from the top, like a chat app:
 * the view takes back the page-top gap, and the header's own padding keeps
 * the name clear of the edge. From `md` both panes show and the gap stays.
 */
export const CHAT_VIEW_OPEN =
	"max-md:-mt-(--page-top) max-md:h-[calc(100dvh-var(--shell-chrome,0rem))]";

/** The chat page's two panes (chat-app.tsx): the channel list, then the conversation. */
export function ChatSkeleton() {
	return (
		<div className={CHAT_VIEW}>
			<div className="w-full shrink-0 space-y-3 px-4 md:w-[340px] md:rounded-3xl md:bg-card md:pt-5 lg:w-[372px]">
				<Skeleton className="h-7 w-24" />
				<Skeleton className="h-10 w-full rounded-full" />
				<SkeletonList className="h-14 w-full rounded-2xl" count={7} />
			</div>
			<div className="hidden flex-1 flex-col gap-4 p-4 md:flex">
				<SkeletonList className="h-10 w-2/3 rounded-[20px]" count={6} />
			</div>
		</div>
	);
}
