import type { Metadata } from "next";
import { Suspense } from "react";

import { requireAdminRole } from "@/components/admin/require-role";
import { CommandsAdmin } from "@/components/servers/admin/commands-admin";

export const metadata: Metadata = { title: "Commands" };

/** Commands manager: mods and up can look, admin and up add, edit and delete. */
export default async function Page() {
	const me = await requireAdminRole("mod", "/admin/servers/commands");
	return (
		// The manager keeps its filters in the address bar (useSearchParams).
		<Suspense>
			<CommandsAdmin role={me.user.role} />
		</Suspense>
	);
}
