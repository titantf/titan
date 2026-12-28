import type { Metadata } from "next";

import {
	playerCollectionMetadata,
	readCollectionTop,
} from "@/components/inventory/player-collection";
import { ProfilePage } from "@/components/social/profile-page";

interface Props {
	params: Promise<{ steamId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { steamId } = await params;
	return playerCollectionMetadata(steamId, "checklist");
}

/** u/{id}/collection/checklist: the Collection tab at the checklist (#3638). */
export default async function ProfileChecklistPage({ params }: Props) {
	const { steamId } = await params;
	return (
		<ProfilePage
			first={readCollectionTop(steamId, "checklist")}
			place="collection"
			steamId={steamId}
		/>
	);
}
