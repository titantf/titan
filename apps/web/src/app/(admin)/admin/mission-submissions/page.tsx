import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { SubmissionList } from "@/components/admin/mission-submissions/submission-list";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Mission reviews" };

/** Missions players sent in from the Mission Maker (mod+; admins accept). */
export default async function MissionSubmissionsPage() {
	await requireAdminRole("mod", "/admin/mission-submissions");
	return (
		<StaffPage
			description="Missions players sent in for the game servers. Mods ask for changes or decline, admins also test and accept them."
			title="Mission reviews"
		>
			<SubmissionList />
		</StaffPage>
	);
}
