import type { Metadata } from "next";
import { Suspense } from "react";

import { SafeHistory } from "@/components/casino/safe-history";

export const metadata: Metadata = { title: "Break the Safe: History" };

export default function BreakTheSafeHistoryPage() {
	// The history reads its search and filters from the URL.
	return (
		<Suspense>
			<SafeHistory />
		</Suspense>
	);
}
