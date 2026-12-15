import type { Metadata } from "next";

import { CustomizationSettings } from "./customization-settings";

export const metadata: Metadata = {
	description: "Theme, colours, snow and motion.",
	title: "Customization",
};

export default function CustomizationSettingsPage() {
	return <CustomizationSettings />;
}
