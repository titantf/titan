import type { Metadata } from "next";

import { playerPetBookMetadata } from "@/components/pets/player-pet-book";
import { ProfilePage } from "@/components/social/profile-page";

interface Props {
	params: Promise<{ steamId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { steamId } = await params;
	return playerPetBookMetadata(steamId);
}

/** u/{id}/collection/pets: the Collection tab at the pet book (#2592, #3638). */
export default async function ProfilePetBookPage({ params }: Props) {
	const { steamId } = await params;
	return <ProfilePage place="collection" steamId={steamId} />;
}
