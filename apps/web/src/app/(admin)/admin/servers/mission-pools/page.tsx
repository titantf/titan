import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { MissionPoolsView } from "@/components/servers/admin/mission-pools/mission-pools-view";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Mission pools · Servers admin" };

export default async function Page() {
	const me = await getMe();
	return (
		<AdminShell
			description="Which Mann vs. Machine missions the servers play, and how often each comes up."
			minRole="mod"
			title="Mission pools"
		>
			<MissionPoolsView canEdit={hasRole(me?.user.role, "admin")} />
		</AdminShell>
	);
}
