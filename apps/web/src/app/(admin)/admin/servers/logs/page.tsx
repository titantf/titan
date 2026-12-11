import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { LogsPanel } from "@/components/servers/admin/logs-panel";

export const metadata: Metadata = { title: "Logs · Servers admin" };

export default async function Page() {
	return (
		<AdminShell
			description="Seed requests and recent player connects."
			minRole="mod"
			title="Server logs"
		>
			<LogsPanel />
		</AdminShell>
	);
}
