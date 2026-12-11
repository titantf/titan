import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { RegistryPanel } from "@/components/servers/admin/registry-panel";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Servers admin" };

export default async function Page() {
	const me = await getMe();
	return (
		<AdminShell
			description="Game server registry and plugin tokens."
			minRole="admin"
			title="Game servers"
		>
			<RegistryPanel role={me?.user.role ?? "user"} />
		</AdminShell>
	);
}
