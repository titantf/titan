import type { Metadata } from "next";

import { SafeGame } from "@/components/casino/safe-game";
import type { SafeView } from "@/components/casino/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Break the Safe" };

export default async function BreakTheSafePage() {
	const initial = await apiGetOrNull<SafeView>("/api/casino/safe");
	return <SafeGame initial={initial} />;
}
