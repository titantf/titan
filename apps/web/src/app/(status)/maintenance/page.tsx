import { DatabaseIcon } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { BackLine } from "@/components/core/api-down-lines";
import { FollowLine } from "@/components/core/follow-line";
import { MaintenanceScreen } from "@/components/core/maintenance-screen";
import { maintenanceCopy } from "@/lib/maintenance";
import { maintenanceStatus } from "@/lib/maintenance-status";

export const metadata: Metadata = { title: "Maintenance" };

/**
 * The maintenance switch's page, shell-styled (the proxy answers every other
 * route with the plain-HTML version, lib/maintenance.ts
 * `maintenancePageHtml`). Read per request: while the cutover's status file
 * is set it says "titan.tf is importing data.", what that means and when it
 * is back; otherwise "titan.tf is closed for maintenance.".
 */
export default async function MaintenancePage() {
	await connection();
	const status = maintenanceStatus();
	const copy = maintenanceCopy(status);
	return (
		<MaintenanceScreen
			description={
				<div className="space-y-2">
					{copy.detail ? <p>{copy.detail}</p> : null}
					<p>
						<BackLine until={status.until} />
					</p>
					<FollowLine />
				</div>
			}
			icon={status.what ? <DatabaseIcon /> : undefined}
			title={copy.title}
		/>
	);
}
