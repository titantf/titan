"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { FilterChips } from "../kit/controls";
import { StaffPage } from "../kit/surface";
import { useUrlFilters } from "../kit/use-url-filters";
import { InGameNews } from "./in-game-news";
import type { NewsEditor } from "./in-game-news-dialog";
import type { NewsView } from "./news-filters";
import { NEWS_FILTER_DEFAULTS, VIEW_RESET } from "./news-filters";
import { PostsList } from "./posts-list";

const VIEWS: { label: string; value: NewsView }[] = [
	{ label: "In-game news", value: "game" },
	{ label: "Blog", value: "blog" },
	{ label: "Patch notes", value: "patches" },
];

const isView = (value: string): value is NewsView =>
	VIEWS.some((v) => v.value === value);

/**
 * Staff console: everything Titan announces. In-game news (mods and up),
 * blog posts and patch notes (mods read, admins and up act). The view and
 * its search, state, order and filters live in the address bar.
 */
export function NewsManager({ role }: { role: string }) {
	const [filters, setFilters] = useUrlFilters(NEWS_FILTER_DEFAULTS);
	const [editor, setEditor] = useState<NewsEditor | null>(null);
	const view: NewsView = isView(filters.view) ? filters.view : "game";
	const canManage = hasRole(role, "admin");

	let action: ReactNode = null;
	if (view === "game") {
		action = (
			<Button onClick={() => setEditor({ mode: "new" })}>
				<PlusIcon aria-hidden /> New in-game news
			</Button>
		);
	} else if (canManage) {
		action =
			view === "blog" ? (
				<Link className={buttonVariants()} href="/blog/new">
					<PlusIcon aria-hidden /> New blog post
				</Link>
			) : (
				<Link className={buttonVariants()} href="/patches/new">
					<PlusIcon aria-hidden /> New patch note
				</Link>
			);
	}

	return (
		<StaffPage
			actions={action}
			description="Everything Titan announces: the news players read in game, the blog and the patch notes. All times are UTC."
			title="News"
		>
			<FilterChips
				label="Section"
				onChange={(next) => setFilters({ ...VIEW_RESET, view: next })}
				options={VIEWS}
				value={view}
			/>
			{view === "game" ? (
				<InGameNews
					editor={editor}
					filters={filters}
					key="game"
					onEditor={setEditor}
					setFilters={setFilters}
				/>
			) : (
				<PostsList
					canManage={canManage}
					filters={filters}
					key={view}
					kind={view}
					newAction={action}
					setFilters={setFilters}
				/>
			)}
		</StaffPage>
	);
}
