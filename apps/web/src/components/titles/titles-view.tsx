"use client";

import type {
	TitleCard,
	TitlePlayer,
	TitlesPage,
} from "@hype/contracts/titles";
import { REGION_OWNER_XP_BOOST_PCT } from "@hype/contracts/titles-catalog";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { docsUrl } from "@/components/core/docs-link";
import { ResetClock } from "@/components/core/reset-clock";
import { QueryView } from "@/components/site/query-state";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { MovesIn } from "./moves-in";
import { TITLES_PATH, TITLES_QUERY_KEY } from "./query";
import { RevokeTitle } from "./revoke-title";
import { TitlePlaque } from "./title-plaque";
import { SAMPLE_TITLES } from "./titles-sample";

/** The two tabs of the page: the titles of the day, the owners of the week. */
export type TitlesTab = "daily" | "weekly";

/** The races are shared for a minute on the server: no point asking sooner. */
const STALE_MS = 60_000;
/** While a title is still being decided (just after it moved): look again. */
const PENDING_POLL_MS = 30_000;

const anyPending = (page: TitlesPage | undefined): boolean =>
	Boolean(
		page &&
			[...page.daily, ...page.regions].some((card) => card.state === "pending")
	);

function Section({
	children,
	intro,
	title,
}: {
	children: ReactNode;
	intro: ReactNode;
	title: string;
}) {
	return (
		<section className="space-y-3">
			<div className="space-y-1">
				<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
					{title}
				</h2>
				{intro}
			</div>
			{children}
		</section>
	);
}

function Plaques({
	cards,
	movesAt,
	nextLabel,
	staff,
	viewer,
}: {
	cards: TitleCard[];
	movesAt: string;
	nextLabel: string;
	staff: boolean;
	viewer: TitlePlayer | null;
}) {
	return (
		<div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
			{cards.map((card) => (
				<TitlePlaque
					action={
						staff && card.state === "held" ? <RevokeTitle card={card} /> : null
					}
					card={card}
					key={card.id}
					movesAt={movesAt}
					nextLabel={nextLabel}
					viewer={viewer}
				/>
			))}
		</div>
	);
}

/** The weekly tab: one owner per region. */
function Weekly({ onDue, page }: { onDue?: () => void; page: TitlesPage }) {
	return (
		<Section
			intro={
				<>
					<p className="max-w-prose text-[15px] text-muted-foreground">
						One owner per region, for a week. The owner is the player from that
						region with the most XP in game the week before, and earns{" "}
						{REGION_OWNER_XP_BOOST_PCT}% more XP in game while holding the
						title. The owner's bonus XP does not count toward keeping the title.
					</p>
					<MovesIn at={page.weekMovesAt} onDue={onDue}>
						Region owners move on <ResetClock weekday={1} />
					</MovesIn>
					{page.viewer && !page.viewer.region ? (
						<p className="text-[13px] text-muted-foreground">
							Your profile has no country, so you are in no region race. The
							country comes from your Steam profile the first time you sign in.
						</p>
					) : null}
				</>
			}
			title="Region owners"
		>
			<Plaques
				cards={page.regions}
				movesAt={page.weekMovesAt}
				nextLabel="next week"
				staff={page.viewer?.staff ?? false}
				viewer={page.viewer?.player ?? null}
			/>
		</Section>
	);
}

/** The daily tab: the titles of the day. */
function Daily({ onDue, page }: { onDue?: () => void; page: TitlesPage }) {
	return (
		<Section
			intro={
				<>
					<p className="max-w-prose text-[15px] text-muted-foreground">
						Top a UTC day and the title is yours for the whole of the next one.
						Then it moves to whoever topped that day.
					</p>
					<MovesIn at={page.movesAt} onDue={onDue}>
						Titles move at <ResetClock />
					</MovesIn>
				</>
			}
			title="Titles of the day"
		>
			<Plaques
				cards={page.daily}
				movesAt={page.movesAt}
				nextLabel="tomorrow"
				staff={page.viewer?.staff ?? false}
				viewer={page.viewer?.player ?? null}
			/>
		</Section>
	);
}

/** The loaded page: the open tab's titles and the guide link. */
function TitlesContent({
	onDue,
	page,
	tab,
}: {
	/** A move time has passed: load the new holders. */
	onDue?: () => void;
	page: TitlesPage;
	tab: TitlesTab;
}) {
	// Signed in is what the session says, not whether this page has a number.
	const { data: me } = useMe();
	const Tab = tab === "weekly" ? Weekly : Daily;
	return (
		<div className="space-y-8">
			{page.viewer || me ? null : (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand/10 px-4 py-3">
					<p className="text-sm">
						Sign in to see your own number and place in every race.
					</p>
					<SteamSignInButton
						callbackURL={tab === "weekly" ? "/titles?tab=weekly" : "/titles"}
						size="sm"
					/>
				</div>
			)}
			<Tab onDue={onDue} page={page} />
			<p className="text-[13px] text-muted-foreground">
				Minimums, ties and what counts are in the{" "}
				<Link
					className="font-medium text-brand-text underline-offset-2 hover:underline"
					href={docsUrl("community/titles") as Route}
				>
					titles guide
				</Link>
				.
			</p>
		</div>
	);
}

/**
 * /titles: the titles of the day, or the region owners of the week. Each
 * plaque shows who holds the title now, who has held it the most and who is
 * leading the race for the next period, with the signed-in player's own number
 * and place. Loaded on the server with the page and refreshed in the browser.
 */
export function TitlesView({
	initial,
	tab,
}: {
	initial: TitlesPage | null;
	tab: TitlesTab;
}) {
	const query = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<TitlesPage>(TITLES_PATH),
		queryKey: TITLES_QUERY_KEY,
		refetchInterval: livePoll<TitlesPage>((latest) =>
			anyPending(latest) ? PENDING_POLL_MS : false
		),
		retry: false,
		staleTime: STALE_MS,
	});
	const reload = () => {
		query.refetch();
	};
	return (
		<QueryView
			data={query.data}
			error={query.error}
			errorTitle="Couldn't load the titles"
			label="Loading the titles"
			loading={query.isPending}
			onRetry={reload}
			sample={SAMPLE_TITLES}
		>
			{(page, isSample) => (
				<TitlesContent
					onDue={isSample ? undefined : reload}
					page={page}
					tab={tab}
				/>
			)}
		</QueryView>
	);
}
