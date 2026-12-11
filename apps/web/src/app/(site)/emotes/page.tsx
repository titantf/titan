import type { EmotesResponse } from "@hype/contracts/chat";
import type { Metadata } from "next";
import { EmotesManager } from "@/components/chat/emotes-manager";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Share new emotes, and add others to your favourites for easy access!",
	title: "Emotes",
};

export default async function EmotesPage() {
	const data = await apiGetForPage<EmotesResponse>(
		"/api/chat/emotes",
		undefined,
		{
			callbackURL: "/emotes",
		}
	);
	const signedIn = data.quota !== null;
	return (
		<PageContainer>
			<PageHeader
				actions={
					signedIn ? null : (
						<SteamSignInButton
							callbackURL="/emotes"
							label="Sign in to add emotes"
						/>
					)
				}
				description="Use them anywhere as :name: in chat, posts and the forum."
				title="Emotes"
			/>
			<EmotesManager initial={data} signedIn={signedIn} />
		</PageContainer>
	);
}
