import type { Metadata } from "next";

import { PlusSettings } from "./plus-settings";

export const metadata: Metadata = { title: "Titan+ settings" };

export default function PlusSettingsPage() {
	return <PlusSettings />;
}
