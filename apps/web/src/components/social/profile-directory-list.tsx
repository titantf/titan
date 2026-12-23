"use client";

import { Badge } from "@hype/ui/components/badge";

import { Flag } from "@/components/core/flag";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { useEndless } from "@/components/site/use-endless";
import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import type { ProfileDirectory } from "@/components/social/types";
import { listHref } from "@/lib/search-query";

type Player = ProfileDirectory["items"][number];

/** A link to a numbered page, so "Load more" works before the script runs. */
const pageHref = (q: string, page: number) =>
	listHref("/profiles", { page, q });

/**
 * The player directory on /profiles (#873): the server renders the first
 * page, the next pages load as the list end nears the screen.
 */
export function ProfileDirectoryList({
	first,
	limit,
	q,
}: {
	first: ProfileDirectory;
	limit: number;
	q: string;
}) {
	const { items, lastPage, list } = useEndless<Player, ProfileDirectory>({
		first,
		key: (p) => p.id,
		path: "/api/social/profiles",
		query: { limit, q: q || undefined },
		queryKey: ["profiles", "directory"],
	});
	const next =
		lastPage && lastPage.page < lastPage.pages
			? pageHref(q, lastPage.page + 1)
			: undefined;
	return (
		<>
			<ul className="divide-y rounded-lg bg-tint">
				{items.map((p) => (
					<li className="flex items-center gap-3 px-3 py-2" key={p.id}>
						<PlayerLink aria-label={p.name} steamId={p.steamId}>
							<AuthorAvatar author={p} size="sm" />
						</PlayerLink>
						<AuthorLine author={p} className="min-w-0 flex-1" />
						{p.country ? (
							<span className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs">
								<Flag code={p.countryCode} />
								<span className="hidden sm:inline">{p.country}</span>
							</span>
						) : null}
						{p.online ? <Badge variant="outline">Online</Badge> : null}
					</li>
				))}
			</ul>
			<InfiniteEnd
				count={items.length}
				nextHref={next}
				noun="players"
				query={list}
				skeletonClassName="h-12 rounded-lg"
			/>
		</>
	);
}
