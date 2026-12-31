"use client";

import { useRouter } from "next/navigation";

/** "View wishlist" on a message about your list (#4987). */
export function useViewWishlist() {
	const router = useRouter();
	return { label: "View wishlist", onClick: () => router.push("/wishlist") };
}
