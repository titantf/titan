import type {
	ReferralRules,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import type { Metadata } from "next";

import { ReferralsView } from "@/components/core/referrals-view";
import { ReferralsVisitor } from "@/components/core/referrals-visitor";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
	...pageMetadata({
		description:
			"Invite a friend to Titan. You both get gems once they have played.",
		path: "/referrals",
		title: "Referrals",
	}),
	...NOINDEX,
};

export default async function ReferralsPage() {
	const data = await apiGetOrNull<ReferralsOverview>("/api/core/referrals");
	return data ? (
		<ReferralsView initial={data} />
	) : (
		<ReferralsVisitor
			rules={await apiGet<ReferralRules>("/api/core/referrals/rules")}
		/>
	);
}
