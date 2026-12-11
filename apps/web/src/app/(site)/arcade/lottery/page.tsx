import type { Metadata } from "next";

import { LotteryGame } from "@/components/casino/lottery-game";
import type { LotteryView } from "@/components/casino/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Lottery" };

export default async function LotteryPage() {
	const initial = await apiGetOrNull<LotteryView>("/api/casino/lottery");
	return <LotteryGame initial={initial} />;
}
