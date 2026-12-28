import { type OldPlayerSearch, toPlayerTab } from "@/lib/player-tab-redirect";

interface Props {
	params: Promise<{ user: string }>;
	searchParams: OldPlayerSearch;
}

/** The old address of a tab of the player's profile (#3638). */
export default async function OldChecklistPage({
	params,
	searchParams,
}: Props) {
	const { user } = await params;
	return toPlayerTab(
		decodeURIComponent(user),
		"collection/checklist",
		searchParams
	);
}
