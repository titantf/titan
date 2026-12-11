import type { Metadata } from "next";
import { Suspense } from "react";

import { LotteryHistory } from "@/components/casino/lottery-history";

export const metadata: Metadata = { title: "Lottery: History" };

export default function LotteryHistoryPage() {
	// The history reads its search and filters from the URL.
	return (
		<Suspense>
			<LotteryHistory />
		</Suspense>
	);
}
