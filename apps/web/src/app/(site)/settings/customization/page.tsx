import type { Metadata } from "next";

import { CustomizationSettings } from "./customization-settings";

export const metadata: Metadata = { title: "Look & feel" };

export default function CustomizationSettingsPage() {
	return <CustomizationSettings />;
}
