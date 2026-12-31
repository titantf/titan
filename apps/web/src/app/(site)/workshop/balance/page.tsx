// Balance Workshop (#1706): changes of weapons and subtitles that players
// suggest and vote on, `?list=` picks the servers and `?episode=` the subtitles
// below the votes. Staff decide about the ones that pass.
import { baseWeapon } from "@hype/contracts/balance/base";
import {
	BALANCE_LISTS,
	type BalanceListId,
	isBanList,
	isTextList,
	listItem,
} from "@hype/contracts/balance/lists";
import {
	EPISODES,
	lineEpisode,
	loadSubtitles,
} from "@hype/contracts/balance/subtitles";
import {
	BALANCE_PASS_SHARE,
	BALANCE_VOTE_DAYS,
	BALANCE_VOTES_MIN,
	type BalanceLive,
	type BalanceSuggestionPage,
} from "@hype/contracts/balance/suggestions";
import { buttonVariants } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { LineOverview } from "@/components/balance/line-overview";
import { BalanceListPicker } from "@/components/balance/list-picker";
import {
	SuggestionList,
	suggestionQuery,
} from "@/components/balance/suggestions/suggestion-list";
import { SuggestionCard } from "@/components/balance/suggestions/suggestion-parts";
import {
	balanceListParam,
	suggestHref,
	type VotesShown,
	votesHref,
	votesTitle,
} from "@/components/balance/suggestions/vote-links";
import { WeaponOverview } from "@/components/balance/weapon-overview";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { NewHere } from "@/components/site/section-visit";
import { NewWeaponVotes } from "@/components/workshop/new-weapon-votes";
import { apiGet } from "@/lib/api";
import { balanceOverview, joinVersions } from "@/lib/balance/overview";
import { balanceTotals } from "@/lib/balance-totals";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

loadSubtitles();

const PATH = "/workshop/balance";
const RULES = `A vote runs ${BALANCE_VOTE_DAYS} days and passes with ${BALANCE_VOTES_MIN} votes or more, ${BALANCE_PASS_SHARE}% of them for it. Then staff decide.`;

export const metadata: Metadata = pageMetadata({
	description:
		"Suggest new weapon stats for Titan's x1000, MvM, Freak Fortress and Machine Attacks servers and vote on what others suggest. Staff decide on what passes.",
	path: PATH,
	title: "Weapon balance votes",
});

/** What the list is, for the text below the title. */
function about(list: BalanceListId): string {
	const { where } = BALANCE_LISTS[list];
	if (isTextList(list)) {
		return `The subtitles of the ${where}, corrected by players.`;
	}
	return isBanList(list)
		? `Weapons nobody can use on the ${where}, picked by players.`
		: `Weapon stats of the ${where}, changed by players.`;
}

/** Everything in the list as it is now; of the subtitles one episode. */
function Overview({
	episode,
	list,
	live,
	votes,
}: {
	episode: string | undefined;
	list: BalanceListId;
	live: BalanceLive;
	votes: VotesShown;
}) {
	const all = balanceOverview(list, live);
	if (!isTextList(list)) {
		return <WeaponOverview list={list} weapons={joinVersions(all)} />;
	}
	const shown =
		EPISODES.find((value) => value === episode) ?? EPISODES[0] ?? "";
	return (
		<LineOverview
			episode={shown}
			episodes={EPISODES}
			key={shown}
			lines={all.filter(({ id }) => lineEpisode(id) === shown)}
			list={list}
			votes={votes}
		/>
	);
}

export default async function BalanceWorkshopPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams;
	const list = balanceListParam(params.list);
	const { note } = BALANCE_LISTS[list];
	const title = votesTitle(list);
	const query = suggestionQuery(params, "open");
	const [result, live, totals, me] = await Promise.all([
		apiGet<BalanceSuggestionPage>(`/api/balance/${list}/suggestions`, {
			...query,
		}),
		apiGet<BalanceLive>(`/api/balance/${list}`),
		balanceTotals("open"),
		getMe(),
	]);
	const weapon = query.weapon ? baseWeapon(list, query.weapon) : null;
	const picked =
		typeof params.episode === "string" ? params.episode : undefined;
	const episode = picked ?? (weapon && lineEpisode(weapon.id));
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Workshop", path: "/workshop" },
					{ name: title, path: PATH },
				])}
			/>
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				actions={
					<>
						<BalanceListPicker list={list} totals={totals} />
						<Link
							className={buttonVariants()}
							href={suggestHref(list, weapon?.id)}
						>
							<PlusIcon />
							Suggest a change
						</Link>
					</>
				}
				description={note ? `${about(list)} ${note}` : about(list)}
				title={title}
			/>
			{weapon ? (
				<p className="mb-4 text-sm">
					Only {weapon.name}.{" "}
					<Link className="underline" href={votesHref(list)}>
						Show every {listItem(list)}
					</Link>
				</p>
			) : null}
			<NewWeaponVotes list={list} />
			<SuggestionList
				defaultView="open"
				episode={picked}
				list={list}
				name="balance-suggestions"
				pathname={PATH}
				query={query}
				result={result}
				rules={RULES}
			>
				{(suggestion) => (
					<SuggestionCard
						key={suggestion.id}
						suggestion={suggestion}
						title={
							<>
								<Link
									className="hover:underline"
									href={`${PATH}/${suggestion.id}` as Route}
								>
									{suggestion.weapon.name}
								</Link>
								<NewHere
									className="ml-2 align-middle"
									id={`${list}:${suggestion.id}`}
								/>
							</>
						}
						viewerId={me?.user.id ?? null}
					/>
				)}
			</SuggestionList>
			<Overview
				episode={episode || undefined}
				list={list}
				live={live}
				votes={{ sort: query.sort, view: query.view }}
			/>
		</PageContainer>
	);
}
