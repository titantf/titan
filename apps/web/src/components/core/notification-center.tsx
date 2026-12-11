"use client";

/**
 * The full notifications page: a category inbox (rail on desktop, chips on
 * phones) with counts, and a toolbar for unread, search, sort and year. The
 * whole view lives in the URL, so it survives reloads and can be linked.
 * Rows are grouped by day, carry a coloured icon per category, and can be
 * marked read or unread one by one.
 */
import { Button } from "@hype/ui/components/button";
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { CheckCheckIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { nearsEnd, scrollArea, viewTopOf } from "@/lib/scroll-area";
import { toast } from "@/lib/toast";
import type { CursorPage } from "@/lib/types";

import {
	Chip,
	NotificationToolbar,
	RailItem,
	ResultCount,
} from "./notification-filters";
import { NotificationList } from "./notification-list";
import type { NotificationView } from "./notification-view";
import {
	categoryTabs,
	listQuery,
	summaryQuery,
	viewToParams,
} from "./notification-view";
import { NOTIFICATIONS_PAGE_SIZE } from "./options";
import type { CoreNotification, NotificationSummary } from "./types";
import { errorMessage } from "./use-settings";

export { type NotificationView, viewToParams } from "./notification-view";

const PAGE_SIZE = NOTIFICATIONS_PAGE_SIZE;

export function NotificationCenter({
	view,
	initialPage,
	initialSummary,
}: {
	view: NotificationView;
	/**
	 * First page + summary for `view`, fetched by the server page so the list
	 * is in the first HTML (no skeleton → list jump after hydration).
	 */
	initialPage?: CursorPage<CoreNotification>;
	initialSummary?: NotificationSummary;
}) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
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
	const list = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<CoreNotification>) =>
			last.nextCursor ?? undefined,
		initialData: initialPage
			? { pageParams: [undefined], pages: [initialPage] }
			: undefined,
		initialPageParam: undefined as string | undefined,
		placeholderData: (previous) => previous,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<CoreNotification>>("/api/core/notifications", {
				...lq,
				cursor: pageParam,
				limit: PAGE_SIZE,
			}),
		queryKey: ["core", "notifications", "center", lq],
	}) as UseInfiniteQueryResult<InfiniteData<CursorPage<CoreNotification>>>;
	const summary = useQuery({
		initialData: initialSummary,
		placeholderData: (previous) => previous,
		queryFn: () =>
			api.get<NotificationSummary>("/api/core/notifications/summary", sq),
		queryKey: ["core", "notifications", "summary", sq],
	});

	// Opening the centre clears the bell badge (legacy: viewed = 1 on page load).
	useEffect(() => {
		api
			.post("/api/core/notifications/viewed")
			.then(() => invalidateMe())
			.catch(() => undefined);
	}, [invalidateMe]);

	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: ["core", "notifications"] }),
			invalidateMe(),
		]);
	const markAll = useMutation({
		mutationFn: () => api.post("/api/core/notifications/read", { all: true }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("All notifications marked as read");
			await refresh();
		},
	});
	const markOne = useMutation({
		mutationFn: ({ id, read }: { id: string; read: boolean }) =>
			api.post("/api/core/notifications/read", { ids: [id], read }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: refresh,
	});

	const byCategory = summary.data?.byCategory ?? {};
	const allCounts = Object.values(byCategory).reduce(
		(acc, c) => ({ total: acc.total + c.total, unread: acc.unread + c.unread }),
		{ total: 0, unread: 0 }
	);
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
					disabled={markAll.isPending || allCounts.unread === 0}
					onClick={() => markAll.mutate()}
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
				    they stuck out and made the whole page scroll sideways. */}
				<nav
					aria-label="Categories"
					className="relative -mx-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 pb-1 md:hidden"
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
					<ResultCount summary={summary.data} />
					<div className="flex items-center gap-1">
						{anyFilter ? (
							<Button onClick={clearAll} size="xs" variant="ghost">
								<XIcon />
								Clear filters
							</Button>
						) : null}
						<Button
							className="md:hidden"
							disabled={markAll.isPending || allCounts.unread === 0}
							onClick={() => markAll.mutate()}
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
					onMark={(id, read) => markOne.mutate({ id, read })}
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
 */
function useLoadMoreOnView({
	fetchNextPage,
	hasNextPage,
	isFetchingNextPage,
}: {
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
}) {
	const endRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const node = endRef.current;
		if (!(node && hasNextPage)) {
			return;
		}
		const root = scrollArea(node);
		const io = new IntersectionObserver(
			(entries) => {
				const top = viewTopOf(root);
				if (entries.some((e) => nearsEnd(e, top)) && !isFetchingNextPage) {
					fetchNextPage();
				}
			},
			{ root, rootMargin: "400px 0px" }
		);
		io.observe(node);
		return () => io.disconnect();
	}, [fetchNextPage, hasNextPage, isFetchingNextPage]);
	return endRef;
}

/**
 * The search text: local while typing, sent to the URL after a pause, and
 * refilled when the URL changes from outside (back/forward, a link).
 */
function useSearchBox(
	committed: string | undefined,
	commit: (q: string | undefined) => void
) {
	const current = committed ?? "";
	const [search, setSearch] = useState(current);
	const debounced = useDebouncedValue(search.trim(), 350);
	const commitRef = useRef(commit);
	commitRef.current = commit;
	const debouncedRef = useRef(debounced);
	debouncedRef.current = debounced;
	useEffect(() => {
		if (debounced !== current) {
			commitRef.current(debounced || undefined);
		}
	}, [debounced, current]);
	useEffect(() => {
		if (current !== debouncedRef.current) {
			setSearch(current);
		}
	}, [current]);
	return [search, setSearch] as const;
}
