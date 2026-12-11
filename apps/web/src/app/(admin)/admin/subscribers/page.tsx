import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { SubscribersManager } from "@/components/admin/subscribers-manager";

export const metadata: Metadata = { title: "Subscribers" };

/**
 * Titan Plus subscribers (admin and up). The manager renders the page frame;
 * the viewer's role decides whether the owner-only controls are shown.
 */
export default async function AdminSubscribersPage() {
	const me = await requireAdminRole("admin", "/admin/subscribers");
	return <SubscribersManager viewerRole={me.user.role} />;
}
