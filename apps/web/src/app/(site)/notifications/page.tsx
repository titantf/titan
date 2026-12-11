import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { NotificationView } from "@/components/core/notification-center";
import { NotificationCenter } from "@/components/core/notification-center";
import { NOTIFICATIONS_PAGE_SIZE } from "@/components/core/options";
import type {
	CoreNotification,
	NotificationSummary,
} from "@/components/core/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";
import type { CursorPage } from "@/lib/types";

export const metadata: Metadata = { title: "Notifications" };

interface Params {
	category?: string;
	filter?: string;
	q?: string;
	sort?: string;
	unread?: string;
	year?: string;
}

const YEAR = /^\d{4}$/u;
const CATEGORY = /^[a-z]{1,20}$/u;

/** Reads the view from the URL; old `?filter=<year|category>` links still work. */
function parseView(p: Params): NotificationView {
	const legacy = p.filter && p.filter !== "recent" ? p.filter : undefined;
	const legacyYear = legacy && YEAR.test(legacy) ? legacy : undefined;
	const legacyCategory = legacy && CATEGORY.test(legacy) ? legacy : undefined;
	const rawCategory = p.category ?? legacyCategory;
	const rawYear = Number(p.year ?? legacyYear);
	const q = p.q?.trim().slice(0, 80);
	return {
		category:
			rawCategory && CATEGORY.test(rawCategory) ? rawCategory : undefined,
		q: q || undefined,
		sort: p.sort === "oldest" ? "oldest" : undefined,
		unread: p.unread === "1" || undefined,
		year:
			Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
				? rawYear
				: undefined,
	};
}

export default async function NotificationsPage({
	searchParams,
}: {
	searchParams: Promise<Params>;
}) {
	const me = await getMe();
	if (!me) {
		redirect("/login?callbackURL=/notifications");
	}
	const view = parseView(await searchParams);
	// First page + counts in the first HTML; the client queries take them as
	// initialData (a failure falls back to the client fetch).
	const [initialPage, initialSummary] = await Promise.all([
		apiGet<CursorPage<CoreNotification>>("/api/core/notifications", {
			category: view.category,
			limit: NOTIFICATIONS_PAGE_SIZE,
			q: view.q,
			sort: view.sort,
			unread: view.unread ? "1" : undefined,
			year: view.year,
		}).catch(() => undefined),
		apiGet<NotificationSummary>("/api/core/notifications/summary", {
			category: view.category,
			q: view.q,
			year: view.year,
		}).catch(() => undefined),
	]);
	return (
		<PageContainer>
			<PageHeader
				description="Trades, replies, rewards and announcements."
				title="Notifications"
			/>
			<NotificationCenter
				initialPage={initialPage}
				initialSummary={initialSummary}
				view={view}
			/>
		</PageContainer>
	);
}
