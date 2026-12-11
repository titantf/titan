import type { Metadata } from "next";

import { EventsManager } from "@/components/admin/events/events-manager";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Events" };

/**
 * Staff events manager (legacy external/admin/events.php): the review queue,
 * what is coming up, what is over and what was removed. Mods and up; what a
 * viewer may edit or remove comes with each row from the API.
 */
export default async function AdminEventsPage() {
	await requireAdminRole("mod", "/admin/events");
	return <EventsManager />;
}
