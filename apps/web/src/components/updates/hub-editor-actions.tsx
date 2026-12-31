"use client";

import { hasRole } from "@hype/auth/role-rank";
import {
	BLOG_DRAFTS_HREF,
	BLOG_DRAFTS_PATH,
} from "@hype/contracts/blog-drafts";
import type { BlogDraftList } from "@hype/contracts/blog-drafts-schemas";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon, PenLineIcon, PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { BlogGrid } from "@/components/social/content-cards";
import type { BlogCard, ListResponse } from "@/components/social/types";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";

// The editors' part of /blog. Editors are admins, as on the API (`isEditor`
// in routes/social).

const useIsEditor = () => {
	const { data: me } = useMe();
	return Boolean(me && hasRole(roleOf(me), "admin"));
};

/** Community writers (#232), and players who still have posts from then. */
const useHasOwnPosts = () => {
	const { data: me } = useMe();
	const { data } = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<BlogDraftList>(BLOG_DRAFTS_PATH),
		queryKey: ["updates-hub-drafts", "own"],
	});
	return Boolean(data && (data.writer || data.items.length > 0));
};

/** "My posts" for writers, "New post" for editors. */
export function HubEditorActions() {
	const editor = useIsEditor();
	const ownPosts = useHasOwnPosts();
	return (
		<>
			{ownPosts ? (
				<Button
					className="pointer-coarse:h-11 max-sm:h-11"
					nativeButton={false}
					render={<Link href={BLOG_DRAFTS_HREF as Route} />}
					size="sm"
					variant="secondary"
				>
					<PenLineIcon /> My posts
				</Button>
			) : null}
			{editor ? (
				<Button
					className="pointer-coarse:h-11 max-sm:h-11"
					nativeButton={false}
					render={<Link href="/blog/new" />}
					size="sm"
				>
					<PlusIcon /> New post
				</Button>
			) : null}
		</>
	);
}

/**
 * The unpublished posts, for editors only. Closed until asked for: drafts pile
 * up, and open they pushed the search and the posts far down the page.
 */
export function HubDrafts() {
	const editor = useIsEditor();
	const [open, setOpen] = useState(false);
	const { data } = useQuery({
		enabled: editor,
		queryFn: () => api.get<ListResponse<BlogCard>>("/api/social/blog"),
		queryKey: ["updates-hub-drafts", "blog"],
	});
	if (!(editor && data?.canEdit && data.drafts.length > 0)) {
		return null;
	}
	return (
		<section aria-labelledby="hub-drafts" className="mb-4 space-y-3">
			<h2 id="hub-drafts">
				<Button
					aria-expanded={open}
					className="pointer-coarse:h-11 max-sm:h-11"
					onClick={() => setOpen(!open)}
					size="sm"
					variant="secondary"
				>
					Drafts ({data.drafts.length})
					<ChevronDownIcon
						className={cn("transition-transform", open && "rotate-180")}
					/>
				</Button>
			</h2>
			{open ? <BlogGrid items={data.drafts} /> : null}
		</section>
	);
}
