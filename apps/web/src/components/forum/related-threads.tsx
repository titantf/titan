import { TagPill } from "./tag-pill";
import { PinnedThreadCard } from "./thread-card";
import type { CategoryLite, ThreadListItem } from "./types";

/** "Similar from <tag>" or "Trending Discussions" (legacy thread page side feed). */
export function RelatedThreads({
	related,
}: {
	related: {
		items: ThreadListItem[];
		kind: "tag" | "trending";
		tag: CategoryLite | null;
	};
}) {
	return (
		<section className="space-y-2">
			<h2 className="flex items-center gap-2 font-medium text-sm">
				{related.kind === "tag" && related.tag ? (
					<>
						Similar from <TagPill tag={related.tag} />
					</>
				) : (
					"Trending Discussions"
				)}
			</h2>
			{related.items.length > 0 ? (
				<div className="space-y-1.5">
					{related.items.map((t) => (
						<PinnedThreadCard key={t.id} thread={t} />
					))}
				</div>
			) : (
				<p className="text-muted-foreground text-sm">No related discussions.</p>
			)}
		</section>
	);
}
