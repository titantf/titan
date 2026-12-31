// Sponsor a quest (#174): a player with a live sponsored server, or a creator,
// pays the credits of a daily contract. Staff review it before players see it.
import type {
	SponsoredQuestMine,
	SponsoredQuestOptions,
} from "@hype/contracts/sponsored-quests";
import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SponsorQuest } from "@/components/sponsored-quests/sponsor-quest";
import { load } from "@/components/support/server-api";
import { pageMetadata } from "@/lib/seo";

const PATH = "/contracts/sponsor";
const DESCRIPTION =
	"Pay for a daily contract in credits. Staff review it, then players get it with your name and a link.";

export const metadata: Metadata = pageMetadata({
	description: DESCRIPTION,
	// Signed out it only asks for a sign-in.
	noindex: true,
	path: PATH,
	title: "Sponsor a quest",
});

export default async function SponsorQuestPage() {
	const [options, mine] = await Promise.all([
		load<SponsoredQuestOptions>("/api/sponsored-quests/options"),
		load<SponsoredQuestMine>("/api/sponsored-quests/mine"),
	]);
	return (
		<PageContainer>
			<PageHeader description={DESCRIPTION} title="Sponsor a quest" />
			{options.ok && mine.ok ? (
				<SponsorQuest mine={mine.data} options={options.data} />
			) : (
				<SignInRequired
					callbackURL={PATH}
					description="Sign in with Steam to sponsor a quest."
				/>
			)}
		</PageContainer>
	);
}
