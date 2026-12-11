import type { Metadata } from "next";

import { DataSettings } from "./data-settings";

export const metadata: Metadata = { title: "Your data" };

export default function DataSettingsPage() {
	return <DataSettings />;
}
