import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ItemEditor } from "@/components/admin/items/item-editor";
import {
	ITEM_PAGE_ROLES,
	isObjectId,
	NEW_ITEM_HREF,
} from "@/components/admin/items/item-pages";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "New item" };

/**
 * A new store item (owner role, like POST /api/inventory/admin/items).
 * `?submission=<id>` starts it from a workshop item submission.
 */
export default async function AdminNewItemPage({
	searchParams,
}: {
	searchParams: Promise<{ submission?: string | string[] }>;
}) {
	const { submission } = await searchParams;
	const back =
		typeof submission === "string"
			? `${NEW_ITEM_HREF}?submission=${encodeURIComponent(submission)}`
			: NEW_ITEM_HREF;
	await requireAdminRole(ITEM_PAGE_ROLES.create, back);
	let submissionId: string | null = null;
	if (submission !== undefined) {
		submissionId = isObjectId(submission) ? submission : notFound();
	}
	return <ItemEditor isRoot itemId={null} submissionId={submissionId} />;
}
