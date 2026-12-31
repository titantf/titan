import type { Metadata } from "next";

import { ChatPrompt } from "@/components/chat/chat-prompt";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { NewMessageButton } from "@/components/social/messages/new-message-button";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Your private messages with other Titan players, on the site and in the game.",
	image: sectionImage("chat"),
	path: "/messages",
	title: "Messages",
});

/** Nobody picked yet; a phone shows only the list beside this. */
export default async function MessagesPage() {
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL="/messages"
					description="Sign in with Steam to read your private messages."
					title="Sign in to see your messages"
				/>
			</PageContainer>
		);
	}
	return (
		<ChatPrompt
			action={<NewMessageButton size="lg">New message</NewMessageButton>}
			text="Only you and the other player can read a conversation."
			title="Pick a player to write to"
		/>
	);
}
