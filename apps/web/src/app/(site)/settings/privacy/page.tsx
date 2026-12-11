import type { Metadata } from "next";

import { PrivacySettings } from "./privacy-settings";

export const metadata: Metadata = { title: "Privacy & trading" };

export default function PrivacySettingsPage() {
	return <PrivacySettings />;
}
