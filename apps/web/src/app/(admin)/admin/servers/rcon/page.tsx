import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { RconPanel } from "@/components/servers/admin/rcon-panel";

export const metadata: Metadata = { title: "Remote command · Servers admin" };

export default async function Page() {
	return (
		<AdminShell
			description="Run server commands remotely through RCON."
			minRole="admin"
			title="Remote command"
		>
			<RconPanel />
		</AdminShell>
	);
}
