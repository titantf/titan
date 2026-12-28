// One suggested change (#1706): old and new, the vote, what staff decided, and
// the comments.
import {
	BALANCE_LISTS,
	isLineId,
	isTextList,
	listItem,
} from "@hype/contracts/balance/lists";
import { changeLine } from "@hype/contracts/balance/stat-words";
import {
	BALANCE_PASS_SHARE,
	BALANCE_VOTES_MIN,
	type BalanceSuggestion,
	suggestedChanges,
} from "@hype/contracts/balance/suggestions";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { OwnSuggestion } from "@/components/balance/suggestions/own-suggestion";
import {
	SuggestionByline,
	SuggestionEdited,
	SuggestionState,
	SuggestionValues,
	SuggestionVotes,
} from "@/components/balance/suggestions/suggestion-parts";
import {
	votesHref,
	votesTitle,
	weaponHref,
} from "@/components/balance/suggestions/vote-links";
import { WeaponStage } from "@/components/balance/weapon-tile";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PageThread } from "@/components/social/page-thread";
import { apiGetOrNull } from "@/lib/api";
import { describe, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** One read for metadata and page; a bad or unknown id is a 404. */
const load = cache(async (id: string) => {
	const suggestion = OBJECT_ID.test(id)
		? await apiGetOrNull<BalanceSuggestion>(`/api/balance/suggestions/${id}`)
		: null;
	if (!suggestion) {
		notFound();
	}
	return suggestion;
});

const changesText = ({ after, before }: BalanceSuggestion) =>
	suggestedChanges(before, after).map(changeLine).join(", ");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const suggestion = await load((await params).id);
	return pageMetadata({
		description: describe(
			`A ${listItem(suggestion.list)} change for Titan's ${BALANCE_LISTS[suggestion.list].where}, suggested by ${suggestion.author.name}: ${changesText(suggestion)}. ${suggestion.reason}`
		),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		noindex: suggestion.status !== "open",
		path: `/workshop/balance/${suggestion.id}`,
		title: `${suggestion.weapon.name} · ${votesTitle(suggestion.list)}`,
	});
}

/** Everything about the same weapon; a subtitle has no page of its own. */
function moreHref({ list, weapon }: BalanceSuggestion): Route {
	if (isTextList(list)) {
		return votesHref(list, weapon.id);
	}
	return weaponHref(list, weapon.id);
}

const NEXT: Record<BalanceSuggestion["status"], string> = {
	accepted: "It went into the game at the next map change of each server.",
	declined: "Staff said no to it.",
	failed: `It needed ${BALANCE_VOTES_MIN} votes and ${BALANCE_PASS_SHARE}% of them for it.`,
	open: `It passes with ${BALANCE_VOTES_MIN} votes or more and ${BALANCE_PASS_SHARE}% of them for it. Then staff decide.`,
	passed: "It passed. Staff decide if it goes into the game.",
	withdrawn: "Its creator took it back.",
};

export default async function SuggestionPage({ params }: Props) {
	const [suggestion, me] = await Promise.all([
		load((await params).id),
		getMe(),
	]);
	const { id, list, note, reason, status, weapon } = suggestion;
	return (
		<PageContainer className="max-w-5xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Workshop", path: "/workshop" },
					{ name: votesTitle(list), path: votesHref(list) },
					{ name: weapon.name, path: `/workshop/balance/${id}` },
				])}
			/>
			<BackLink href={votesHref(list)}>{votesTitle(list)}</BackLink>
			<PageHeader
				badge={<SuggestionState suggestion={suggestion} />}
				description={<SuggestionByline suggestion={suggestion} />}
				title={weapon.name}
			/>
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
				<section
					aria-label="The change"
					className="min-w-0 overflow-hidden rounded-xl bg-card"
				>
					{isLineId(weapon.id) ? null : (
						<WeaponStage className="h-40 w-full sm:h-56" id={weapon.id} />
					)}
					<div className="space-y-4 p-4">
						<SuggestionValues suggestion={suggestion} />
						<p className="break-words">{reason}</p>
						<SuggestionEdited suggestion={suggestion} />
						<p className="text-muted-foreground text-sm">
							For the {BALANCE_LISTS[list].where}. {BALANCE_LISTS[list].note}
						</p>
						{status === "open" && me?.user.id === suggestion.author.id ? (
							<OwnSuggestion suggestion={suggestion} />
						) : null}
					</div>
				</section>
				<section className="min-w-0 space-y-3 rounded-xl bg-card p-4 lg:sticky lg:top-(--page-top)">
					<h2 className="font-semibold">Vote</h2>
					<SuggestionVotes
						signIn={
							me ? undefined : (
								<SteamSignInButton
									callbackURL={`/workshop/balance/${id}`}
									label="Sign in to vote"
								/>
							)
						}
						suggestion={suggestion}
						viewerId={me?.user.id ?? null}
					/>
					<p className="text-muted-foreground text-sm">{NEXT[status]}</p>
					{note ? (
						<p className="break-words rounded-lg bg-tint px-3 py-2 text-sm">
							Staff: {note}
						</p>
					) : null}
					<Link className="text-sm underline" href={moreHref(suggestion)}>
						More about this {listItem(list)}
					</Link>
				</section>
			</div>
			<div className="mt-4">
				<PageThread id={id} type="balance" />
			</div>
		</PageContainer>
	);
}
