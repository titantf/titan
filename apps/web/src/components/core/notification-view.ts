// The notifications page's view (category, unread, year, sort, search): its
// URL parameters, its API queries, the category tabs and the day groups.

import type { CoreNotification } from "@/components/core/types";
import { addDays } from "@/components/events/utils";
import { CATEGORY_ORDER } from "./notification-categories";

/** What the page shows; every field maps to a URL parameter. */
export interface NotificationView {
	category?: string;
	q?: string;
	sort?: "newest" | "oldest";
	unread?: boolean;
	year?: number;
}

/** URL search params for a view; defaults are left out. */
export function viewToParams(view: NotificationView) {
	const params = new URLSearchParams();
	if (view.category) {
		params.set("category", view.category);
	}
	if (view.unread) {
		params.set("unread", "1");
	}
	if (view.year) {
		params.set("year", String(view.year));
	}
	if (view.sort === "oldest") {
		params.set("sort", "oldest");
	}
	if (view.q) {
		params.set("q", view.q);
	}
	return params;
}

/** Query for the list API (same names as the URL). */
export const listQuery = (view: NotificationView) => ({
	category: view.category,
	q: view.q || undefined,
	sort: view.sort === "oldest" ? "oldest" : undefined,
	unread: view.unread ? "1" : undefined,
	year: view.year,
});

export const summaryQuery = (view: NotificationView) => ({
	category: view.category,
	q: view.q || undefined,
	year: view.year,
});

export interface Counts {
	total: number;
	unread: number;
}

/** "All" plus each category with notifications; the shown one always stays. */
export function categoryTabs(
	byCategory: Record<string, Counts>,
	all: Counts,
	active: string | undefined
) {
	const tabs: { count: number; key?: string; total: number }[] = [
		{ count: all.unread, key: undefined, total: all.total },
		...CATEGORY_ORDER.map((key) => ({
			count: byCategory[key]?.unread ?? 0,
			key,
			total: byCategory[key]?.total ?? 0,
		})),
	];
	return tabs.filter((t) => !t.key || t.total > 0 || t.key === active);
}

/**
 * Day groups in list order: Today, Yesterday, This week, then by month.
 * Days start at midnight in `zone`, the viewer's. Without one they are UTC
 * days: the server does not know the viewer's time zone, so the first render
 * in the browser has to match the server's page.
 */
export function groupByDay(
	items: CoreNotification[],
	zone: string | null,
	now = new Date()
) {
	const timeZone = zone ?? "UTC";
	const daysAgo = (days: number) => addDays(now, -days, timeZone).getTime();
	const today = daysAgo(0);
	const yesterday = daysAgo(1);
	const thisWeek = daysAgo(6);
	const label = (iso: string) => {
		const d = new Date(iso);
		const t = d.getTime();
		if (t >= today) {
			return "Today";
		}
		if (t >= yesterday) {
			return "Yesterday";
		}
		if (t >= thisWeek) {
			return "This week";
		}
		return d.toLocaleDateString(zone ? undefined : "en-US", {
			month: "long",
			timeZone,
			year: "numeric",
		});
	};
	const groups: { items: CoreNotification[]; label: string }[] = [];
	for (const n of items) {
		const l = label(n.createdAt);
		const last = groups.at(-1);
		if (last?.label === l) {
			last.items.push(n);
		} else {
			groups.push({ items: [n], label: l });
		}
	}
	return groups;
}
