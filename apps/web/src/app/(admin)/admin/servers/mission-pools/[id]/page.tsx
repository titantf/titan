import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isObjectId } from "@/components/admin/items/item-pages";
import { requireAdminRole } from "@/components/admin/require-role";
import { MissionPoolPage } from "@/components/servers/admin/mission-pools/mission-pool-page";

export const metadata: Metadata = { title: "Mission pool · Servers admin" };

/** One mission pool. Mods look; admins and up edit, like the API. */
export default async function Page({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole(
		"mod",
		`/admin/servers/mission-pools/${id}`
	);
	if (!isObjectId(id)) {
		notFound();
	}
	return <MissionPoolPage canEdit={hasRole(me.user.role, "admin")} id={id} />;
}
