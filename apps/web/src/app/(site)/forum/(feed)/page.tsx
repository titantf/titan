// Legacy forum.php (list view: Overview / What's New / Recent / Trending / Top / Subscribed / Search).
import type { Metadata } from "next";
import type { ForumSearchParams } from "@/components/forum/forum-list-page";
import { ForumListPage } from "@/components/forum/forum-list-page";

export const metadata: Metadata = {
	alternates: { types: { "application/rss+xml": "/api/forum/rss" } },
	description: "Discussions, guides, suggestions and announcements.",
	title: "Forum",
};

export default function ForumPage({
	searchParams,
}: {
	searchParams: ForumSearchParams;
}) {
	return <ForumListPage searchParams={searchParams} />;
}
