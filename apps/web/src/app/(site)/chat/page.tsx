import { isValidChannel } from "@hype/contracts/chat";
import type { Metadata } from "next";

import { chatHref } from "@/components/chat/channel-identity";
import { ChatApp } from "@/components/chat/chat-app";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Communicate with players across the whole server network in real time.",
	title: "Chat",
};

interface Props {
	/** `?channel=global` or `?channel=<host:port>` opens that channel. */
	searchParams: Promise<{ channel?: string | string[] }>;
}

export default async function ChatPage({ searchParams }: Props) {
	const [me, { channel }] = await Promise.all([getMe(), searchParams]);
	const picked =
		typeof channel === "string" && isValidChannel(channel) ? channel : null;
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL={chatHref(picked)}
					description="Chat runs across the entire server network. Sign in with Steam to join the conversation."
					title="Sign in to chat"
				/>
			</PageContainer>
		);
	}
	return <ChatApp initialChannel={picked} />;
}
