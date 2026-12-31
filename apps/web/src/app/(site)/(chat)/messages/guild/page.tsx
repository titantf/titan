import type { Metadata } from "next";

import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { GroupPane } from "@/components/social/messages/groups/group-pane";
import type { ChatView } from "@/components/social/messages/groups/group-queries";
import { apiGetOrNull } from "@/lib/api";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"The chat of your guild: write to every member, on the site and in the game.",
	image: sectionImage("guilds"),
	path: "/messages/guild",
	title: "Guild chat",
});

export default async function GuildChatPage() {
	if (!(await getMe())) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL="/messages/guild"
					description="Sign in with Steam to write to your guild."
					title="Sign in to see your guild chat"
				/>
			</PageContainer>
		);
	}
	const initial = await apiGetOrNull<ChatView>("/api/social/group-chats/guild");
	return <GroupPane id={null} initial={initial} />;
}
