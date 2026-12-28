import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { MissionBookView } from "@/components/stats/mission-book/mission-book";
import { mvmBookHref } from "@/config/collection-views";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

const ABOUT =
	"Every MvM mission with chests: which ones you finished, your stars and the chests still to get.";

/** The viewer's own book is about nobody in particular: not indexed. */
export const metadata = pageMetadata({
	description: ABOUT,
	noindex: true,
	path: mvmBookHref(),
	title: "MvM Book",
});

/** /missions: your MvM Book (#4074). */
export default async function MissionBookPage() {
	const steamId = (await getMe())?.profile?.steamId;
	return (
		<PageContainer>
			{steamId ? (
				<MissionBookView user={steamId} />
			) : (
				<>
					<PageHeader description={ABOUT} title="MvM Book" />
					<SignInRequired
						callbackURL={mvmBookHref()}
						description="Sign in to see your own MvM Book."
					/>
				</>
			)}
		</PageContainer>
	);
}
