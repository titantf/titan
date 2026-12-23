import { isValidChannel } from "@hype/contracts/chat";
import type { SponsorSlot } from "@hype/contracts/sponsor-lines";
import type { Metadata } from "next";
import { cookies } from "next/headers";

import { chatHref } from "@/components/chat/channel-identity";
import { ChatApp } from "@/components/chat/chat-app";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet } from "@/lib/api";
import { CHAT_LIST_COOKIE, parseChatListWidth } from "@/lib/chat-list-width";
import { CHAT_SPONSOR_COOKIE, openSponsorLine } from "@/lib/chat-sponsor";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

/** Signed out, the page is only a sign-in prompt: kept out of search. */
export const metadata: Metadata = { ...NOINDEX, title: "Chat" };

interface Props {
	/** `?channel=global` or `?channel=<host:port>` opens that channel. */
	searchParams: Promise<{ channel?: string | string[] }>;
}

export default async function ChatPage({ searchParams }: Props) {
	const [me, { channel }, cookieStore] = await Promise.all([
		getMe(),
		searchParams,
		cookies(),
	]);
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
	const sponsor = await apiGet<SponsorSlot>("/api/chat/sponsor").catch(
		() => null
	);
	return (
		<ChatApp
			initialChannel={picked}
			initialListWidth={parseChatListWidth(
				cookieStore.get(CHAT_LIST_COOKIE)?.value
			)}
			initialSponsor={openSponsorLine(
				sponsor?.line,
				cookieStore.get(CHAT_SPONSOR_COOKIE)?.value
			)}
		/>
	);
}
