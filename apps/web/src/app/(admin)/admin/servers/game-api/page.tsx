import type { Metadata } from "next";

import { AdminShell } from "@/components/servers/admin/admin-shell";
import { GameApiPanel } from "@/components/servers/admin/game-api-panel";

export const metadata: Metadata = { title: "Game API · Servers admin" };

export default function Page() {
	return (
		<AdminShell
			description="Game API v1: per-server sync, trust tier, suspension and the event audit."
			minRole="admin"
			title="Game API"
		>
			<GameApiPanel />
		</AdminShell>
	);
}
