import type { FortuneState } from "@hype/contracts/fortune";
import { FORTUNE_NAME, FORTUNE_TAGLINE } from "@hype/contracts/fortune-catalog";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FortuneGame } from "@/components/arcade/fortune/fortune-game";
import { WinningsNote } from "@/components/arcade/winnings-note";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { ApiError, apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

const PATH = "/arcade/fortune";

const CRUMBS = breadcrumbList([
	{ name: "Arcade", path: "/arcade" },
	{ name: "Fort Fortune", path: "/arcade/fortune" },
]);

type Search = Promise<Record<string, string | string[] | undefined>>;

/** `?fixture=1` in a development build: the game runs on its local fixture. */
const fixtureAsked = async (searchParams: Search) =>
	process.env.NODE_ENV === "development" &&
	(await searchParams).fixture === "1";

/**
 * The player's game, "signed-out" for a visitor, or the not-found page when
 * the API refuses it (403 or 404).
 */
async function loadGame(): Promise<FortuneState | "signed-out"> {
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

/** The title only when the page exists for this player. */
export async function generateMetadata({
	searchParams,
}: {
	searchParams: Search;
}): Promise<Metadata> {
	if (!(await fixtureAsked(searchParams))) {
		await loadGame();
	}
	return pageMetadata({
		description:
			"Fort Fortune, a game in the Titan arcade: spin the reels, build TF2 maps one landmark at a time, and attack or raid the maps that other players have built.",
		path: "/arcade/fortune",
		title: "Fort Fortune",
	});
}

export default async function FortunePage({
	searchParams,
}: {
	searchParams: Search;
}) {
	if (await fixtureAsked(searchParams)) {
		return (
			<>
				<JsonLd data={CRUMBS} />
				<FortuneGame />
			</>
		);
	}
	const game = await loadGame();
	if (game === "signed-out") {
		return (
			<PageContainer>
				<JsonLd data={CRUMBS} />
				<PageHeader description={FORTUNE_TAGLINE} title={FORTUNE_NAME} />
				<WinningsNote className="pb-4" />
				<SignInRequired
					callbackURL={PATH}
					description="Sign in to spin and build your own maps."
				/>
			</PageContainer>
		);
	}
	return (
		<>
			<JsonLd data={CRUMBS} />
			<FortuneGame initial={game} />
		</>
	);
}
