import {
	BIRTHDAY_SENT_PATH,
	type BirthdayFriendList,
	type BirthdayGiftList,
	birthdayGiftPath,
} from "@hype/contracts/birthday-gifts";
import type { Metadata } from "next";

import { GiftSendView } from "@/components/birthday/gifts/send/send-view";
import { SentGifts } from "@/components/birthday/gifts/send/sent-gifts";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { messagesFor } from "@/i18n/server";
import { translate } from "@/i18n/translate";
import { apiGet } from "@/lib/api";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Send a friend a wrapped birthday gift: items from your inventory.",
	path: "/inventory/gift",
	title: "Birthday gifts",
});

const STEAMID64_RE = /^\d{17}$/u;

const DESCRIPTION =
	"On a friend's birthday, and for a week after, wrap them items from your inventory.";

/** The birthday gift flow (`?to=<steamId>` picks the friend) and the gifts you sent. */
export default async function BirthdayGiftPage({
	searchParams,
}: {
	searchParams: Promise<{ to?: string | string[] }>;
}) {
	const [{ to }, me, messages] = await Promise.all([
		searchParams,
		getMe(),
		messagesFor("inventory"),
	]);
	const t = (text: string) => translate(messages, text);
	const target = typeof to === "string" && STEAMID64_RE.test(to) ? to : null;
	if (!me) {
		return (
			<PageContainer>
				<PageHeader description={t(DESCRIPTION)} title={t("Birthday gifts")} />
				<SignInRequired
					callbackURL={target ? birthdayGiftPath(target) : BIRTHDAY_SENT_PATH}
					description={t("Sign in to send a friend a birthday gift.")}
				/>
			</PageContainer>
		);
	}
	// Both lists render with the first HTML (the client queries take them as
	// initial data); a failure leaves them to the client, which shows retry.
	const [friends, sent] = await Promise.all([
		apiGet<BirthdayFriendList>("/api/birthday-gifts/friends").catch(
			() => undefined
		),
		apiGet<BirthdayGiftList>("/api/birthday-gifts/sent").catch(() => undefined),
	]);
	return (
		<PageContainer className="space-y-10">
			<PageHeader description={t(DESCRIPTION)} title={t("Birthday gifts")} />
			<GiftSendView
				initialFriends={friends}
				key={`${me.user.id}:${target ?? "pick"}`}
				to={target}
				viewer={me.user.id}
			/>
			<SentGifts initial={sent} />
		</PageContainer>
	);
}
