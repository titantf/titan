import type { Metadata } from "next";

import { ProfilePage } from "@/components/social/profile-page";
import { playerMissionBookMetadata } from "@/components/stats/mission-book/player-mission-book";

interface Props {
	params: Promise<{ steamId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { steamId } = await params;
	return playerMissionBookMetadata(steamId);
}

/** u/{id}/collection/mvm: the Collection tab at the MvM Book (#4074). */
export default async function ProfileMissionBookPage({ params }: Props) {
	const { steamId } = await params;
	return <ProfilePage place="collection" steamId={steamId} />;
}
