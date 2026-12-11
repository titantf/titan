import type { Metadata } from "next";

import { ConnectionsSettings } from "./connections-settings";

export const metadata: Metadata = { title: "Connections" };

export default function ConnectionsSettingsPage() {
	return <ConnectionsSettings />;
}
