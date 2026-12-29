import type { Metadata } from "next";

import { ProfilePage, profileMetadata } from "@/components/social/profile-page";

interface Props {
	params: Promise<{ steamId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { steamId } = await params;
	return profileMetadata(steamId, "wishlist");
}

/**
 * u/{id}/wishlist: a profile on its Wishlist tab (#4987). A page of its own,
 * so that a shared link shows the list (opengraph-image.tsx beside it).
 */
export default async function ProfileWishlistPage({ params }: Props) {
	const { steamId } = await params;
	return <ProfilePage place="wishlist" steamId={steamId} />;
}
