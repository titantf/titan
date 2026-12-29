import { ViewerDate } from "@/components/core/viewer-date";
import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import type { AuthorSummary } from "@/components/social/types";
import "@/updates.css";
import "@/updates-entry.css";

/**
 * The date and the author under a blog post's title. The picture and the name
 * are one piece, so on a narrow screen they move to the next line together.
 */
export function ContentByline({
	author,
	publishedAt,
}: {
	author: AuthorSummary | null;
	publishedAt: string;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
			<ViewerDate at={publishedAt} className="upd-hero-date font-semibold" />
			{author ? (
				<span className="flex min-w-0 max-w-full items-center gap-2">
					<span className="sr-only">by</span>
					<AuthorAvatar author={author} size="sm" />
					{/* On a phone the room is for the name. */}
					<AuthorLine author={author} levelClassName="max-sm:hidden" />
				</span>
			) : null}
		</div>
	);
}
