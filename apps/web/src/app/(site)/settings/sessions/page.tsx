import type { Metadata } from "next";

import { SessionsSettings } from "./sessions-settings";

export const metadata: Metadata = { title: "Sessions" };

export default function SessionsSettingsPage() {
	return <SessionsSettings />;
}
