import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ItemEditor } from "@/components/admin/items/item-editor";
import {
	ITEM_PAGE_ROLES,
	isObjectId,
} from "@/components/admin/items/item-pages";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Edit item" };

/**
 * Item Editor of one store item. Admins and up, like GET and PATCH
 * /api/inventory/admin/items/:id; admins change the presentation fields only,
 * the owner role everything.
 */
export default async function AdminItemPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole(ITEM_PAGE_ROLES.edit, `/admin/items/${id}`);
	if (!isObjectId(id)) {
		notFound();
	}
	return <ItemEditor isRoot={hasRole(me.user.role, "root")} itemId={id} />;
}
