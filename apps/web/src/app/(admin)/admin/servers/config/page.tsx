import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { ConfigPanel } from "@/components/servers/admin/config-panel";

export const metadata: Metadata = { title: "Config · Servers admin" };

export default async function Page() {
	return (
		<AdminShell
			description="Integrations: Discord webhooks, cost goal, FastDL."
			minRole="root"
			title="Config"
		>
			<ConfigPanel />
		</AdminShell>
	);
}
