import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { BanReviewList } from "@/components/admin/ban-reviews/review-list";
import { BanReviewSettingsForm } from "@/components/admin/ban-reviews/review-settings-form";
import { StrikeSettingsForm } from "@/components/admin/ban-reviews/strike-settings-form";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Ban votes" };

/**
 * Staff votes on long bans, ban appeals and unbans of someone else's ban
 * (mod+). Every case, vote and reason is open to all staff.
 */
export default async function BanReviewsPage() {
	const me = await requireAdminRole("mod", "/admin/ban-reviews");
	const root = hasRole(me.user.role, "root");
	return (
		<StaffPage
			description="Staff vote on long bans, appeals and unbans. The whole team sees every vote and reason."
			title="Ban votes"
		>
			<BanReviewList root={root}>
				<BanReviewSettingsForm canEdit={root} />
				<StrikeSettingsForm canEdit={root} />
			</BanReviewList>
		</StaffPage>
	);
}
