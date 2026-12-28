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
	return playerCollectionMetadata(steamId, "book");
}

/** u/{id}/collection: a profile on its Collection tab, open at the book (#3638). */
export default async function ProfileCollectionPage({ params }: Props) {
	const { steamId } = await params;
	return (
		<ProfilePage
			first={readCollectionTop(steamId, "book")}
			place="collection"
			steamId={steamId}
		/>
	);
}
