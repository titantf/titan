import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { BuildsPanel } from "@/components/servers/admin/builds-panel";

export const metadata: Metadata = { title: "Builds · Servers admin" };

export default async function Page() {
	return (
		<AdminShell
			description="The Titan build each game server reports, and whether it is behind the published one."
			minRole="mod"
			title="Builds"
		>
			<BuildsPanel />
		</AdminShell>
	);
}
