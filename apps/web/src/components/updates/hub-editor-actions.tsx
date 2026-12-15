"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { BlogGrid, PatchGrid } from "@/components/social/content-cards";
import type {
	BlogCard,
	ListResponse,
	PatchCard,
} from "@/components/social/types";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

// The editors' part of the /updates hub while it shows blog posts or patch
// notes (the old /blog and /patches lists redirect there). Editors are
// admins, as on the API (`isEditor` in routes/social).

type EditorType = "blog" | "patch";

const useIsEditor = () => {
	const { data: me } = useMe();
	return Boolean(me && hasRole(me.user.role, "admin"));
};

/** "New post" or "New patch notes", for editors only. */
export function HubEditorActions({ type }: { type: EditorType }) {
	if (!useIsEditor()) {
		return null;
	}
	return (
		<Button
			nativeButton={false}
			render={<Link href={type === "blog" ? "/blog/new" : "/patches/new"} />}
			size="sm"
		>
			<PlusIcon /> {type === "blog" ? "New post" : "New patch notes"}
		</Button>
	);
}

/** The unpublished posts or patch notes, for editors only. */
export function HubDrafts({ type }: { type: EditorType }) {
	const editor = useIsEditor();
	const { data } = useQuery({
		enabled: editor,
		queryFn: () =>
			api.get<ListResponse<BlogCard> | ListResponse<PatchCard>>(
				type === "blog" ? "/api/social/blog" : "/api/social/patches"
			),
		queryKey: ["updates-hub-drafts", type],
	});
	if (!(editor && data?.canEdit && data.drafts.length > 0)) {
		return null;
	}
	return (
		<section aria-labelledby="hub-drafts" className="mb-8 space-y-3">
			<h2 className="font-medium text-muted-foreground text-sm" id="hub-drafts">
				Drafts
			</h2>
			{type === "blog" ? (
				<BlogGrid items={data.drafts as BlogCard[]} />
			) : (
				<PatchGrid items={data.drafts as PatchCard[]} />
			)}
		</section>
	);
}
