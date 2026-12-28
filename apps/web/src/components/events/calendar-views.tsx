"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { CursorPage } from "@hype/contracts/pagination";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ClockIcon, EyeIcon, PencilIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { BackLink } from "@/components/site/back-link";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { PageHeader } from "@/components/site/page-header";
import { Prose } from "@/components/site/prose";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { EventBanner } from "./event-banner";
import { HostAvatar } from "./host-avatar";
import type { CalendarDetail, CalendarListItem } from "./types";
import { formatDate } from "./utils";

type CalendarPage = CursorPage<CalendarListItem>;

/**
 * Townhall posts, newest first. The server renders the first page
 * (`initial`, null when it failed); more pages load on demand.
 */
export function CalendarList({
	initial,
	drafts,
}: {
	initial: CalendarPage | null;
	drafts: boolean;
}) {
	const { data: me } = useMe();
	const admin = hasRole(roleOf(me), "admin");
	const query = useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: initial
			? { pageParams: [undefined], pages: [initial] }
			: undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CalendarPage>("/api/events/calendar", {
				cursor: pageParam,
				drafts: drafts ? "1" : undefined,
			}),
		queryKey: ["events", "calendar", drafts],
	});
	// biome-ignore lint/suspicious/noUnnecessaryConditions: data is undefined while the first page loads when there is no server-rendered `initial`
	const items = uniqueItems(query.data?.pages, (p) => p.id);
	return (
		<div className="space-y-3">
			{admin ? (
				<div className="flex justify-end">
					<Link className={buttonVariants({ size: "sm" })} href="/calendar/new">
						<PlusIcon /> New post
					</Link>
				</div>
			) : null}
			<QueryState
				empty={
					<Empty className="rounded-2xl bg-card">
						<EmptyHeader>
							<EmptyTitle>No announcements yet</EmptyTitle>
							<EmptyDescription>
								Looking for an event? The seasonal events page has the dates of
								every big event.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Link
								className={buttonVariants({ className: "min-h-11" })}
								href="/events/seasonal"
							>
								See seasonal events
							</Link>
						</EmptyContent>
					</Empty>
				}
				error={firstLoadError(query)}
				errorTitle="Couldn't load the calendar"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={<SkeletonList className="h-32 rounded-2xl" count={4} />}
			>
				<div className="grid gap-3 sm:grid-cols-2">
					{items.map((p) => (
						<Link
							className="group"
							href={`/calendar/${p.id}`}
							key={p.id}
							prefetch={false}
						>
							<EventBanner className="h-32 rounded-2xl" event={p} px={560}>
								<div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 p-3 text-center text-white transition-colors group-hover:bg-black/40">
									<h2 className="font-display font-extrabold text-xl uppercase leading-none">
										{p.title}
									</h2>
									<p className="text-sm text-white/80">
										{formatDate(p.publishedAt)}
									</p>
								</div>
								{p.visible ? null : (
									<Badge className="absolute top-2 left-2" variant="secondary">
										Hidden
									</Badge>
								)}
							</EventBanner>
						</Link>
					))}
				</div>
			</QueryState>
			{query.data ? (
				<InfiniteEnd
					count={items.length}
					noun="posts"
					query={query}
					skeletonClassName="h-32 rounded-2xl"
				/>
			) : null}
		</div>
	);
}

export function CalendarPostView({ detail }: { detail: CalendarDetail }) {
	const { post, author, patch, previous } = detail;
	return (
		<article className="space-y-6">
			<div>
				<BackLink className="mb-3" href="/calendar">
					Calendar
				</BackLink>
				<PageHeader
					actions={
						detail.canEdit ? (
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={`/calendar/${post.id}/edit`}
							>
								<PencilIcon /> Edit
							</Link>
						) : null
					}
					badge={
						post.visible ? null : (
							<Badge variant="secondary">Hidden from the public</Badge>
						)
					}
					className="pb-0"
					description={
						<span className="flex flex-wrap items-center gap-x-4 gap-y-1">
							<span className="flex items-center gap-2">
								by <HostAvatar profile={author} showName />
							</span>
							<span>{formatDate(post.publishedAt)}</span>
							<span
								className="flex items-center gap-1"
								title="Estimated reading time based on the average human reading speed."
							>
								<ClockIcon className="size-4" /> {post.readingTime} read
							</span>
							<span className="flex items-center gap-1 tabular-nums">
								<EyeIcon className="size-4" /> <Num value={post.views} />
							</span>
						</span>
					}
					title={post.title}
				/>
			</div>
			{post.banner ? (
				<EventBanner className="h-56 rounded-2xl" event={post} priority />
			) : null}
			{patch ? (
				<a
					className="block"
					href={`/patches/${encodeURIComponent(patch.number)}`}
				>
					<EventBanner
						className="h-24 rounded-2xl"
						event={{ banner: patch.banner, id: patch.id }}
						px={960}
					>
						<div className="absolute inset-0 flex items-center justify-center bg-black/50 font-display font-extrabold text-white text-xl uppercase">
							Update {patch.number}
						</div>
					</EventBanner>
				</a>
			) : null}
			<Prose html={post.contentHtml} />
			{previous ? (
				<Link
					className="flex flex-col gap-0.5 rounded-2xl bg-card p-4 transition-colors hover:bg-muted"
					href={`/calendar/${previous.id}`}
				>
					<span className="text-muted-foreground text-xs">Previous post</span>
					<span className="font-medium">{previous.title}</span>
				</Link>
			) : null}
		</article>
	);
}
