import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireAdminRole } from "@/components/admin/require-role";
import { AdminUserOrders } from "@/components/commerce/admin-orders";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Player orders" };

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

/** orders.php?id=: all exchange orders of one player. */
export default async function CommerceUserOrdersPage({
	params,
}: {
	params: Promise<{ userId: string }>;
}) {
	const { userId } = await params;
	await requireAdminRole("admin", `/admin/commerce/orders/${userId}`);
	if (!OBJECT_ID.test(userId)) {
		notFound();
	}
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader title="Player orders" />
			<AdminUserOrders userId={userId} />
		</PageContainer>
	);
}
