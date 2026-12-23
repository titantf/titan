"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { BlogGrid } from "@/components/social/content-cards";
import type { BlogCard, ListResponse } from "@/components/social/types";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";

// The editors' part of the /updates hub while it shows blog posts (the old
// /blog list redirects there). Editors are admins, as on the API (`isEditor`
// in routes/social). Patch notes are a read-only archive (#1421).

const useIsEditor = () => {
	const { data: me } = useMe();
	return Boolean(me && hasRole(roleOf(me), "admin"));
};

/** "New post", for editors only. */
export function HubEditorActions() {
	if (!useIsEditor()) {
		return null;
	}
	return (
		<Button nativeButton={false} render={<Link href="/blog/new" />} size="sm">
			<PlusIcon /> New post
		</Button>
	);
}

/** The unpublished posts, for editors only. */
export function HubDrafts() {
	const editor = useIsEditor();
	const { data } = useQuery({
		enabled: editor,
		queryFn: () => api.get<ListResponse<BlogCard>>("/api/social/blog"),
		queryKey: ["updates-hub-drafts", "blog"],
	});
	if (!(editor && data?.canEdit && data.drafts.length > 0)) {
		return null;
	}
	return (
		<section aria-labelledby="hub-drafts" className="mb-8 space-y-3">
			<h2 className="font-medium text-muted-foreground text-sm" id="hub-drafts">
				Drafts
			</h2>
			<BlogGrid items={data.drafts} />
		</section>
	);
}
