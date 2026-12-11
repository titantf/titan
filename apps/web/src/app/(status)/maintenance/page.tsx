import { SettingsIcon } from "lucide-react";
import type { Metadata } from "next";

import { StatusScreen } from "@/components/core/status-screen";

export const metadata: Metadata = { title: "Under Maintenance" };

export default function MaintenancePage() {
	return (
		<StatusScreen
			description="We are currently performing scheduled maintenance. We will be back shortly. Follow our Steam group for updates."
			icon={<SettingsIcon className="animate-spin [animation-duration:3s]" />}
			title="Under Maintenance"
		/>
	);
}
