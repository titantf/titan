"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { Badge } from "@hype/ui/components/badge";
import Link from "next/link";

import { InfiniteEnd } from "@/components/site/infinite-list";
import { useEndless } from "@/components/site/use-endless";

import { DefaultThumbnail } from "./default-thumbnail";
import { ON_MEDIA_BADGE, Stars, StatusBadge } from "./shared";
import type { WorkshopList, WorkshopListItem } from "./types";

/**
 * The workshop's submission grid (#873): the server renders the first page,
 * the next pages load as the end of the grid nears the screen.
 */
export function WorkshopGrid({
	first,
	query,
}: {
	first: WorkshopList;
	/** The URL's filters and sort, without the page. */
	query: Record<string, string>;
}) {
	const { items, lastPage, list } = useEndless({
		first,
		key: (item: WorkshopListItem) => item.id,
		path: "/api/workshop/submissions",
		query,
		queryKey: ["workshop", "submissions"],
	});
	// A plain link to the next page, so "Load more" works before the script.
	const next = new URLSearchParams(query);
	next.set("page", String((lastPage?.page ?? first.page) + 1));
	return (
		<>
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
				{items.map((item) => (
					<Link
						className="group overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong"
						href={`/workshop/${item.id}`}
						key={item.id}
					>
						<div className="relative aspect-square bg-muted">
							{item.thumbnail ? (
								// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
								<img
									alt=""
									className="size-full object-cover"
									height={200}
									loading="lazy"
									src={item.thumbnail}
									width={200}
								/>
							) : (
								<DefaultThumbnail
									label={
										item.subtitle
											? `${item.type}, ${itemTypeName(item.subtitle)}`
											: item.type
									}
									title={item.title}
								/>
							)}
							<div className="absolute top-2 left-2 flex gap-1">
								{item.result === "pending" ? null : (
									<StatusBadge onMedia result={item.result} />
								)}
								{item.deleted ? (
									<Badge className={ON_MEDIA_BADGE} variant="destructive">
										Deleted
									</Badge>
								) : null}
							</div>
						</div>
						<div className="space-y-1 p-3">
							<h2 className="truncate font-medium text-sm">{item.title}</h2>
							<Stars stars={item.rating.stars} />
							<p className="truncate text-muted-foreground text-xs">
								{item.type}
								{item.subtitle ? `, ${itemTypeName(item.subtitle)}` : ""}
							</p>
							<p className="truncate text-muted-foreground text-xs">
								by {item.author.name}
							</p>
						</div>
					</Link>
				))}
			</div>
			<InfiniteEnd
				count={items.length}
				nextHref={`/workshop?${next.toString()}`}
				noun="submissions"
				query={list}
				skeletonClassName="h-64 rounded-xl"
			/>
		</>
	);
}
