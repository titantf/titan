"use client";

import { useQuery } from "@tanstack/react-query";
import { MegaphoneIcon, NewspaperIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import type { HomePanel } from "@/components/social/types";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { bannerSrc } from "@/lib/art-src";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { validDate } from "@/lib/utc";

import {
	WIDE_THUMB_PX,
	WidgetCard,
	WidgetLink,
	WidgetLoading,
	WidgetThumb,
} from "../widget-card";
import { useWidgetSeed } from "../widget-seed";

/** The home panel's read (apps/server routes/social/feed.ts, cached 60 s). */
const PANEL_PATH = "/api/social/home";

/** The whole list, in the same tab. */
const UPDATES_HREF = "/updates";

/** How many posts the widget lists (#997: the latest few, not one). */
const NEWS_ROWS = 5;

/** The day of an update: the same for everybody, so UTC. */
const UPDATE_DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

interface NewsLine {
	/** The post's banner, or "" (the kind's icon shows instead). */
	banner: string;
	date: string;
	href: Route;
	id: string;
	kind: "Blog" | "Update";
	title: string;
}

/** The newest updates and blog posts of the panel, newest first. */
export function latestNews(
	panel: HomePanel | null,
	limit = NEWS_ROWS
): NewsLine[] {
	if (!panel) {
		return [];
	}
	const lines: NewsLine[] = [
		...panel.news.blogs.map((blog) => ({
			banner: blog.banner?.trim() ?? "",
			date: blog.publishedAt,
			href: `/blog/${blog.id}` as Route,
			id: `b${blog.id}`,
			kind: "Blog" as const,
			title: blog.title,
		})),
		...panel.news.updates.map((update) => ({
			banner: update.cover?.url ?? "",
			date: update.date,
			href: update.href as Route,
			id: `u${update.id}`,
			kind: "Update" as const,
			title: update.title,
		})),
	];
	lines.sort((a, b) => b.date.localeCompare(a.date));
	return lines.slice(0, limit);
}

function NewsRow({ line }: { line: NewsLine }) {
	const t = useT();
	const date = validDate(line.date);
	return (
		<li>
			<Link
				className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 outline-none hover:bg-background/70 focus-visible:ring-2 focus-visible:ring-ring"
				href={line.href}
			>
				<WidgetThumb
					icon={line.kind === "Blog" ? NewspaperIcon : MegaphoneIcon}
					shape="wide"
					src={bannerSrc(line.banner, WIDE_THUMB_PX) || null}
				/>
				<span className="min-w-0 flex-1">
					<span className="line-clamp-2 font-semibold text-sm group-hover:underline">
						{line.title}
					</span>
					<span className="mt-0.5 block text-muted-foreground text-xs">
						{t(line.kind)}
						{date ? " · " : ""}
						{line.kind === "Blog" ? (
							<ViewerDate at={date} format="day" />
						) : (
							date && UPDATE_DAY.format(date)
						)}
					</span>
				</span>
			</Link>
		</li>
	);
}

/**
 * The newest few updates and blog posts, newest first, each a link (same
 * tab), and "View all" to the list of updates. Starts
 * from the panel the page read on the server (GET /api/social/home) and reads
 * it again when it goes stale. Hidden when there is nothing (#997).
 */
export function NewsWidget() {
	const t = useT();
	const seed = useWidgetSeed();
	const { data, isError } = useQuery({
		initialData: seed.panel ?? undefined,
		queryFn: () => api.get<HomePanel>(PANEL_PATH),
		queryKey: ["social", "home", "panel"],
		staleTime: 60_000,
	});
	const lines = latestNews(data ?? null);
	if (lines.length === 0) {
		return data || isError ? null : (
			<WidgetCard title={t(HOME_WIDGET_TITLES.news)}>
				<WidgetLoading rows={3} />
			</WidgetCard>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href={UPDATES_HREF}>{t("View all")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.news)}
		>
			<ul className="space-y-1">
				{lines.map((line) => (
					<NewsRow key={line.id} line={line} />
				))}
			</ul>
		</WidgetCard>
	);
}
