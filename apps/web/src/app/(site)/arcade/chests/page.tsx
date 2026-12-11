import type { Metadata } from "next";

import { ChestOpener } from "@/components/inventory/chest-opener";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Open the chests in your inventory.",
	title: "Chests",
};

export default async function ChestsPage() {
	const me = await getMe();
	return (
		<PageContainer>
			<PageHeader
				description="Click a chest to open it, or unbox many at once."
				title="Chests"
			/>
			{me ? (
				<ChestOpener />
			) : (
				<SignInRequired
					callbackURL="/arcade/chests"
					description="Sign in to open your chests."
				/>
			)}
		</PageContainer>
	);
}
