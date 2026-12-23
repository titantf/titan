import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { BanReviewList } from "@/components/admin/ban-reviews/review-list";
import { BanReviewSettingsForm } from "@/components/admin/ban-reviews/review-settings-form";
import { StrikeSettingsForm } from "@/components/admin/ban-reviews/strike-settings-form";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Ban reviews" };

/**
 * Staff votes on long bans, ban appeals and unbans of someone else's ban
 * (mod+). Every case, vote and reason is open to all staff.
 */
export default async function BanReviewsPage() {
	const me = await requireAdminRole("mod", "/admin/ban-reviews");
	return (
		<StaffPage
			description="No one staff member decides a long ban, an appeal or lifting someone else's ban alone. Each case goes to a staff vote, and every vote and reason is open to the team."
			title="Ban reviews"
		>
			<BanReviewList />
			<BanReviewSettingsForm canEdit={hasRole(me.user.role, "root")} />
			<StrikeSettingsForm canEdit={hasRole(me.user.role, "root")} />
		</StaffPage>
	);
}
