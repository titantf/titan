import type { ReferralsOverview } from "@hype/contracts/referrals";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ReferralsView } from "@/components/core/referrals-view";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Share your referral link. You and your friend both get gems once they have played.",
	title: "Referrals",
};

export default async function ReferralsPage() {
	const data = await apiGetOrNull<ReferralsOverview>("/api/core/referrals");
	if (!data) {
		redirect("/login?callbackURL=/referrals");
	}
	return <ReferralsView initial={data} />;
}
