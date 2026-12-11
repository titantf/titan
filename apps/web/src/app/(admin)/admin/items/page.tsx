import type { Metadata } from "next";
import {
	ITEM_PAGE_ROLES,
	ITEMS_HREF,
} from "@/components/admin/items/item-pages";
import { ItemsManager } from "@/components/admin/items/items-manager";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Items" };

/**
 * Items manager: every store item with search, filters, two views and the
 * owner's bulk actions. Admins read the list like GET /api/inventory/admin/items;
 * filters live in the address bar and are read by the manager itself.
 */
export default async function AdminItemsPage() {
	const me = await requireAdminRole(ITEM_PAGE_ROLES.list, ITEMS_HREF);
	return <ItemsManager viewerRole={me.user.role} />;
}
