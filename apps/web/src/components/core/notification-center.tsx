"use client";

/**
 * The full notifications page: a category inbox (rail on desktop, chips on
 * phones) with counts, and a toolbar for unread, search, sort and year. The
 * whole view lives in the URL, so it survives reloads and can be linked; the
 * page around it remembers all but the search for the next visit.
 * Rows are grouped by day, carry a coloured icon per category, and can be
 * marked read or unread one by one.
 */
import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import {
	type InfiniteData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import { CheckCheckIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type {
	CoreNotification,
	NotificationSummary,
} from "@/components/core/types";
import { useLitTabInView } from "@/hooks/use-lit-tab-in-view";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { instantView } from "@/lib/instant-save";
import { NOTIFICATIONS_KEY } from "@/lib/live/query-keys";
import { watchEnd } from "@/lib/scroll-area";
import type { CursorPage } from "@/lib/types";
import {
	Chip,
	NotificationToolbar,
	RailItem,
	ResultCount,
} from "./notification-filters";
import { NotificationList } from "./notification-list";
import {
	categoryTabs,
	listQuery,
	type NotificationView,
	summaryQuery,
	viewToParams,
} from "./notification-view";
import { NOTIFICATIONS_PAGE_SIZE } from "./options";
import {
	ALL_READ,
	markPage,
	type ReadMark,
	useMarkNotifications,
} from "./use-mark-notifications";

export { type NotificationView, viewToParams } from "./notification-view";

const PAGE_SIZE = NOTIFICATIONS_PAGE_SIZE;

/** The counts once everything is read; one mark waits for the server's. */
const markCounts = (
	summary: NotificationSummary,
	{ ids }: ReadMark
): NotificationSummary =>
	ids === "all"
		? {
				...summary,
				byCategory:
					summary.byCategory &&
					Object.fromEntries(
						Object.entries(summary.byCategory).map(([key, { total }]) => [
							key,
							{ total, unread: 0 },
						])
					),
				unread: 0,
			}
		: summary;

export function NotificationCenter({
	view,
	initialPage,
	initialSummary,
	readAt,
}: {
	view: NotificationView;
	/**
	 * First page + summary for `view`, fetched by the server page so the list
	 * is in the first HTML (no skeleton → list jump after hydration).
	 */
	initialPage?: CursorPage<CoreNotification>;
	initialSummary?: NotificationSummary;
	/**
	 * When the server read them. Back brings the page as it was first sent, so
	 * after a long time away the list is old and has to be read again.
	 */
	readAt: number;
}) {
	const invalidateMe = useInvalidateMe();
	const { data: me } = useMe();
	const router = useRouter();
	const pathname = usePathname();

	// The newest view asked for: two quick clicks must not undo each other
	// while the URL (and so `view`) is still catching up.
	const latest = useRef(view);
	useEffect(() => {
		latest.current = view;
	}, [view]);
	const setView = (patch: Partial<NotificationView>) => {
		latest.current = { ...latest.current, ...patch };
		const next = viewToParams(latest.current).toString();
		router.replace(`${pathname}${next ? `?${next}` : ""}` as Route, {
			scroll: false,
		});
	};

	// Search box: typed text is local, the URL follows after a pause.
	const [search, setSearch] = useSearchBox(view.q, (q) => setView({ q }));

	const lq = listQuery(view);
	const sq = summaryQuery(view);
	const listKey = [...NOTIFICATIONS_KEY, "center", lq];
	const summaryKey = [...NOTIFICATIONS_KEY, "summary", sq];
	const list = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<CoreNotification>) =>
			last.nextCursor ?? undefined,
		initialData: initialPage
			? { pageParams: [undefined], pages: [initialPage] }
			: undefined,
		initialDataUpdatedAt: readAt,
		initialPageParam: undefined as string | undefined,
		placeholderData: (previous) => previous,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<CoreNotification>>("/api/core/notifications", {
				...lq,
				cursor: pageParam,
				limit: PAGE_SIZE,
			}),
		queryKey: listKey,
	}) as UseInfiniteQueryResult<InfiniteData<CursorPage<CoreNotification>>>;
	const summary = useQuery({
		initialData: initialSummary,
		initialDataUpdatedAt: readAt,
		placeholderData: (previous) => previous,
		queryFn: () =>
			api.get<NotificationSummary>("/api/core/notifications/summary", sq),
		queryKey: summaryKey,
	});

	// Opening the centre clears the bell badge (legacy: viewed = 1 on page load).
	useEffect(() => {
		api
			.post("/api/core/notifications/viewed")
			.then(() => invalidateMe())
			.catch(() => undefined);
	}, [invalidateMe]);

	const mark = useMarkNotifications([
		instantView<InfiniteData<CursorPage<CoreNotification>>, ReadMark>({
			queryKey: listKey,
			show: (data, change) => ({
				...data,
				pages: data.pages.map((page) => markPage(page, change)),
			}),
		}),
		instantView<NotificationSummary, ReadMark>({
			queryKey: summaryKey,
			show: markCounts,
		}),
	]);

	const byCategory = summary.data?.byCategory ?? {};
	const allCounts = Object.values(byCategory).reduce(
		(acc, c) => ({ total: acc.total + c.total, unread: acc.unread + c.unread }),
		{ total: 0, unread: 0 }
	);
	// The counts follow the filters, but the button marks every one (#4373).
	const nothingUnread =
		allCounts.unread === 0 && (me?.unreadNotifications ?? 0) === 0;
	const years = summary.data?.years ?? [];
	const anyFilter = Boolean(
		view.category || view.unread || view.year || view.q
	);
	const clearAll = () => {
		setSearch("");
		latest.current = {};
		router.replace(pathname as Route, { scroll: false });
	};

	const endRef = useLoadMoreOnView(list);

	const visibleTabs = categoryTabs(byCategory, allCounts, view.category);
	const chipsRef = useRef<HTMLElement>(null);
	useLitTabInView(chipsRef, view.category ?? "all");

	return (
		<div className="grid gap-5 md:grid-cols-[232px_minmax(0,1fr)] md:gap-8">
			{/* Desktop: inbox rail. */}
			<aside className="hidden md:sticky md:top-16 md:block md:self-start">
				<nav aria-label="Categories" className="space-y-0.5">
					{visibleTabs.map((t) => (
						<RailItem
							active={view.category === t.key}
							category={t.key}
							count={t.count}
							key={t.key ?? "all"}
							onSelect={() => setView({ category: t.key })}
							total={t.total}
						/>
					))}
				</nav>
				<Button
					className="mt-4 w-full"
					disabled={nothingUnread}
					onClick={() => mark.mutate(ALL_READ)}
					size="sm"
					variant="secondary"
				>
					<CheckCheckIcon />
					Mark all as read
				</Button>
			</aside>

			<section className="min-w-0 space-y-4">
				{/* Phone: category chips you can swipe. `relative` keeps the chips'
				    screen-reader labels (absolute) inside the scroller; without it
				    they stuck out and made the whole page scroll sideways. The
				    room above and below a chip (36px) is the rest of its 44px tap area
				    and shows its focus ring. */}
				<nav
					aria-label="Categories"
					className="page-bleed relative -mt-1.5 flex gap-1.5 overflow-x-auto py-1.5 [scrollbar-width:none] md:hidden"
					ref={chipsRef}
				>
					{visibleTabs.map((t) => (
						<Chip
							active={view.category === t.key}
							category={t.key}
							count={t.count}
							key={t.key ?? "all"}
							onSelect={() => setView({ category: t.key })}
						/>
					))}
				</nav>

				<NotificationToolbar
					onSearch={setSearch}
					search={search}
					setView={setView}
					unread={summary.data?.unread ?? 0}
					view={view}
					years={years}
				/>

				{/* What is shown, and a way back. */}
				<div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
					<ResultCount summary={summary.data} unreadOnly={view.unread} />
					<div className="flex items-center gap-1">
						{anyFilter ? (
							<Button
								onClick={(event) => {
									keepFocusNear(event);
									clearAll();
								}}
								size="xs"
								variant="ghost"
							>
								<XIcon />
								Clear filters
							</Button>
						) : null}
						<Button
							className="md:hidden"
							disabled={nothingUnread}
							onClick={() => mark.mutate(ALL_READ)}
							size="xs"
							variant="ghost"
						>
							<CheckCheckIcon />
							Mark all read
						</Button>
					</div>
				</div>

				<NotificationList
					anyFilter={anyFilter}
					endRef={endRef}
					list={list}
					onClear={clearAll}
					onMark={(ids, read) => mark.mutate({ ids, read })}
					view={view}
				/>
			</section>
		</div>
	);
}

/**
 * Loads the next page when the end of the list comes near, watched inside
 * the box that scrolls the list (the window when none does), so the margin
 * counts there. A reader already past the end, in the footer, gets no page
 * on their own: the list would keep growing above them. "Load more" stays.
 * A page that failed waits for "Retry", or it would be asked for on and on.
 */
function useLoadMoreOnView({
	fetchNextPage,
	hasNextPage,
	isFetchingNextPage,
	isFetchNextPageError,
}: {
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	isFetchNextPageError: boolean;
}) {
	const endRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const node = endRef.current;
		if (!(node && hasNextPage) || isFetchNextPageError) {
			return;
		}
		return watchEnd(node, "400px 0px", () => {
			if (!isFetchingNextPage) {
				fetchNextPage();
			}
		});
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError]);
	return endRef;
}

/**
 * The search text: local while typing, sent to the URL after a pause, and
 * refilled when the URL changes from outside (back/forward, a link, "Clear
 * filters"), which also drops what was typed but not sent yet (#4371).
 */
function useSearchBox(
	committed: string | undefined,
	commit: (q: string | undefined) => void
) {
	const current = committed ?? "";
	const [search, setSearch] = useState(current);
	const commitRef = useRef(commit);
	commitRef.current = commit;
	// The search the URL has, or gets with the change just sent.
	const sent = useRef(current);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => {
		if (current !== sent.current) {
			clearTimeout(timer.current);
			sent.current = current;
			setSearch(current);
		}
	}, [current]);
	useEffect(() => () => clearTimeout(timer.current), []);
	const type = (text: string) => {
		setSearch(text);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			const q = text.trim();
			if (q !== sent.current) {
				sent.current = q;
				commitRef.current(q || undefined);
			}
		}, 350);
	};
	return [search, type] as const;
}
