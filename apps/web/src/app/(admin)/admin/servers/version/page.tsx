import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { VersionPanel } from "@/components/servers/admin/version-panel";

export const metadata: Metadata = { title: "Versioning · Servers admin" };

export default async function Page() {
	return (
		<AdminShell
			description="Plugin build the game servers should run."
			minRole="root"
			title="Versioning"
		>
			<VersionPanel />
		</AdminShell>
	);
}
