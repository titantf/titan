import type { Metadata } from "next";

import { PrivacySettings } from "./privacy-settings";

export const metadata: Metadata = {
	description: "Who can see your profile and send you trades.",
	title: "Privacy",
};

export default function PrivacySettingsPage() {
	return <PrivacySettings />;
}
