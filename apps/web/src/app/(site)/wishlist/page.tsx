import type { Route } from "next";
import { redirect } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { profileTabHref } from "@/config/profile-pages";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

/** Sends the viewer on to a list of their own: not indexed. */
export const metadata = pageMetadata({
	description: "Your wishlist: the items you wish for, the most wanted first.",
	noindex: true,
	path: "/wishlist",
	title: "Wishlist",
});

/** /wishlist: your own list, on the Wishlist tab of your profile (#4987). */
export default async function WishlistPage() {
	const steamId = (await getMe())?.profile?.steamId;
	if (steamId) {
		redirect(profileTabHref(steamId, "wishlist") as Route);
	}
	return (
		<PageContainer>
			<PageHeader title="Wishlist" />
			<SignInRequired
				callbackURL="/wishlist"
				description="Sign in to see your wishlist."
			/>
		</PageContainer>
	);
}
