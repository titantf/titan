"use client";

import { useQuery } from "@tanstack/react-query";
import { NewspaperIcon, ScrollTextIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import type { HomePanel } from "@/components/social/types";
import { api } from "@/lib/api-client";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { validDate } from "@/lib/utc";

import {
	WidgetCard,
	WidgetLink,
	WidgetLoading,
	WidgetThumb,
} from "../widget-card";
import { useWidgetSeed } from "../widget-seed";

/** The home panel's read (apps/server routes/social/feed.ts, cached 60 s). */
const PANEL_PATH = "/api/social/home";

/** All news: the updates hub (blogs and patch notes), in the same tab. */
const UPDATES_HREF = "/updates";

/** How many posts the widget lists (#997: the latest few, not one). */
const NEWS_ROWS = 5;

/** The day of a patch note: the same for everybody, so UTC. */
const PATCH_DAY = new Intl.DateTimeFormat("en-US", {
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
	kind: "News" | "Patch notes";
	title: string;
}

/** The newest blog posts and patch notes of the panel, newest first. */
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
			kind: "News" as const,
			title: blog.title,
		})),
		...panel.news.patches.map((patch) => ({
			banner: patch.banner?.trim() ?? "",
			date: patch.publishedAt,
			href: `/patches/${encodeURIComponent(patch.number)}` as Route,
			id: `p${patch.id}`,
			kind: "Patch notes" as const,
			title: `Patch ${patch.number}${patch.title ? ` (${patch.title})` : ""}`,
		})),
	];
	lines.sort((a, b) => b.date.localeCompare(a.date));
	return lines.slice(0, limit);
}

function NewsRow({ line }: { line: NewsLine }) {
	const date = validDate(line.date);
	return (
		<li>
			<Link
				className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 outline-none hover:bg-background/70 focus-visible:ring-2 focus-visible:ring-ring"
				href={line.href}
			>
				<WidgetThumb
					icon={line.kind === "News" ? NewspaperIcon : ScrollTextIcon}
					shape="wide"
					src={line.banner || null}
				/>
				<span className="min-w-0 flex-1">
					<span className="block truncate font-semibold text-sm group-hover:underline">
						{line.title}
					</span>
					<span className="mt-0.5 block text-muted-foreground text-xs">
						{line.kind}
						{date ? " · " : ""}
						{line.kind === "News" ? (
							<ViewerDate at={date} format="day" />
						) : (
							date && PATCH_DAY.format(date)
						)}
					</span>
				</span>
			</Link>
		</li>
	);
}

/**
 * Latest news: the newest few patch notes and blog announcements, newest
 * first, each a link (same tab), and "View all" to the updates hub. Starts
 * from the panel the page read on the server (GET /api/social/home) and reads
 * it again when it goes stale. Hidden when there is no news (#997).
 */
export function NewsWidget() {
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
			<WidgetCard title={HOME_WIDGET_TITLES.news}>
				<WidgetLoading rows={3} />
			</WidgetCard>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href={UPDATES_HREF}>View all</WidgetLink>}
			title={HOME_WIDGET_TITLES.news}
		>
			<ul className="space-y-1">
				{lines.map((line) => (
					<NewsRow key={line.id} line={line} />
				))}
			</ul>
		</WidgetCard>
	);
}
