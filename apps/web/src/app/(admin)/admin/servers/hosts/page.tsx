import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { AdminShell } from "@/components/servers/admin/admin-shell";
import { HostsView } from "@/components/servers/admin/hosts/hosts-view";
import { TestServersPanel } from "@/components/servers/admin/hosts/test-servers-panel";

export const metadata: Metadata = { title: "Server machines" };

export default async function Page() {
	const me = await requireAdminRole("mod");
	return (
		<AdminShell
			description="Status, console, files and backups of each server's machine."
			minRole="mod"
			title="Server machines"
		>
			{hasRole(me.user.role, "admin") ? <TestServersPanel /> : null}
			<HostsView />
		</AdminShell>
	);
}
