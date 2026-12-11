import type { Metadata } from "next";

import { GeneralSettings } from "./general-settings";

export const metadata: Metadata = { title: "General settings" };

export default function GeneralSettingsPage() {
	return <GeneralSettings />;
}
