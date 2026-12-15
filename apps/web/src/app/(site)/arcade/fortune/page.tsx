import type { FortuneState } from "@hype/contracts/fortune";
import { FORTUNE_NAME, FORTUNE_TAGLINE } from "@hype/contracts/fortune-catalog";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FortuneGame } from "@/components/arcade/fortune/fortune-game";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { ApiError, apiGet } from "@/lib/api";
import { getFeatureFlags } from "@/lib/feature-flags";

const PATH = "/arcade/fortune";

type Search = Promise<Record<string, string | string[] | undefined>>;

/** `?fixture=1` in a development build: the game runs on its local fixture. */
const fixtureAsked = async (searchParams: Search) =>
	process.env.NODE_ENV === "development" &&
	(await searchParams).fixture === "1";

/**
 * The player's game, "signed-out" for a visitor, or the not-found page: while
 * the `fortune` flag is off the API answers 404 to everyone, signed in or not,
 * so the page does not exist.
 */
async function loadGame(): Promise<FortuneState | "signed-out"> {
	// The flag first: a visitor must not get a sign-in prompt for a hidden game.
	if (!(await getFeatureFlags()).fortune) {
		notFound();
	}
	try {
		return await apiGet<FortuneState>("/api/fortune");
	} catch (error) {
		if (error instanceof ApiError && error.status === 401) {
			return "signed-out";
		}
		if (
			error instanceof ApiError &&
			(error.status === 403 || error.status === 404)
		) {
			notFound();
		}
		throw error;
	}
}

/** The title only when the page exists, so a hidden game names itself nowhere. */
export async function generateMetadata({
	searchParams,
}: {
	searchParams: Search;
}): Promise<Metadata> {
	if (!(await fixtureAsked(searchParams))) {
		await loadGame();
	}
	return { description: FORTUNE_TAGLINE, title: FORTUNE_NAME };
}

export default async function FortunePage({
	searchParams,
}: {
	searchParams: Search;
}) {
	if (await fixtureAsked(searchParams)) {
		return <FortuneGame />;
	}
	const game = await loadGame();
	if (game === "signed-out") {
		return (
			<PageContainer>
				<PageHeader description={FORTUNE_TAGLINE} title={FORTUNE_NAME} />
				<SignInRequired
					callbackURL={PATH}
					description="Sign in to spin and build your own maps."
				/>
			</PageContainer>
		);
	}
	return <FortuneGame initial={game} />;
}
