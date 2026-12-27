import type { Metadata } from "next";

import { ListedPlayers } from "@/components/admin/cheater-lists/listed-players";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Known cheaters" };

/** Players of ours on a public list of known cheaters (mod+). */
export default async function CheaterListsPage() {
	await requireAdminRole("mod", "/admin/cheater-lists");
	return (
		<StaffPage
			description="Players here who are on a public list of TF2 cheaters. The lists are old: watch someone play before you act."
			title="Known cheaters"
		>
			<ListedPlayers />
		</StaffPage>
	);
}
