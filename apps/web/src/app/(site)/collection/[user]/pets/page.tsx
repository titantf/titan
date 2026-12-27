import type { Metadata } from "next";

import {
	PlayerPetBook,
	playerPetBookMetadata,
} from "@/components/pets/player-pet-book";

interface Props {
	params: Promise<{ user: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { user } = await params;
	return playerPetBookMetadata(decodeURIComponent(user));
}

/** collection/{id}/pets (#2592): the pet book of a player. */
export default async function UserPetBookPage({ params }: Props) {
	const { user } = await params;
	return <PlayerPetBook user={decodeURIComponent(user)} />;
}
