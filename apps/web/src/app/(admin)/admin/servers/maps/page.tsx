import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { MapsAdmin } from "@/components/servers/admin/maps-admin";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Maps · Servers admin" };

export default async function Page() {
	const me = await getMe();
	return (
		<AdminShell
			description="Map pictures, details and ratings, map requests and the newest maps list."
			minRole="mod"
			title="Maps"
		>
			<MapsAdmin role={me?.user.role ?? "user"} />
		</AdminShell>
	);
}
