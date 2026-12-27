"use client";

import type { HuntAnswer, HuntCard, HuntView } from "@hype/contracts/hunt";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useEffect } from "react";

import { QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";

import { HuntCards, HuntCardsToCome } from "./hunt-cards";
import { HuntEnds, HuntNowPanel, NextHunt } from "./hunt-now";
import {
	HuntClaim,
	HuntHand,
	HuntLeaves,
	HuntPrize,
	HuntWon,
} from "./hunt-prize";
import { HuntStandings } from "./hunt-standings";
import { HuntSteps } from "./hunt-steps";
import { useHunt, useHuntClaim, useHuntMine } from "./use-hunt";

type Next = HuntAnswer["next"];

const NO_CARDS: readonly number[] = [];

/** The main part, and what goes with it: beside it where there is room. */
const COLUMNS =
	"grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-y-10";

/** No hunt has run yet: what it will be, and nothing made up. */
function NoHunt({
	cards,
	next,
	returnDays,
}: {
	cards: readonly HuntCard[];
	next: Next;
	returnDays: number | null;
}) {
	return (
		<div className="space-y-10">
			{next ? (
				<NextHunt next={next} />
			) : (
				<section className="hunt-panel space-y-3 p-6 sm:p-8">
					<h2 className="text-balance font-display font-extrabold text-3xl uppercase leading-none">
						No hunt yet
					</h2>
					<p className="max-w-prose text-pretty text-white/90">
						Nobody has started a hunt so far. When one starts, the cards and
						their clues show up here.
					</p>
				</section>
			)}
			<HuntSteps returnDays={returnDays} />
			<div className="mx-auto max-w-3xl">
				<HuntCardsToCome cards={cards} />
			</div>
		</div>
	);
}

function Hunt({
	hunt,
	next,
	returnDays,
}: {
	hunt: HuntView;
	next: Next;
	returnDays: number | null;
}) {
	const { data: me } = useMe();
	const running = hunt.state === "running";
	const mine = useHuntMine(hunt.number, running && Boolean(me));
	const claim = useHuntClaim(hunt.number);
	const hand = mine.data?.hunt === hunt.number ? mine.data : undefined;
	const held = hand?.held ?? NO_CARDS;
	// The public answer is a few seconds behind the claim.
	const claimed = claim.data;
	const full = held.length === hunt.cards.length;
	const won = !running || claimed !== undefined;
	const iWon =
		claimed !== undefined ||
		(hunt.winner !== null && hunt.winner.steamId === me?.user.steamId);
	useEffect(() => {
		if (claimed) {
			announce("You won the hunt.");
		}
	}, [claimed]);
	return (
		<div className="space-y-10">
			<div className="space-y-1">
				<p className="break-words font-display font-extrabold text-3xl leading-tight">
					{hunt.name}
				</p>
				{hunt.endsAt && !won ? <HuntEnds at={hunt.endsAt} /> : null}
			</div>
			<div className={COLUMNS}>
				<div className="space-y-4">
					{won ? <HuntWon claimed={claimed} hunt={hunt} mine={iWon} /> : null}
					{!won && full ? (
						<HuntClaim busy={claim.isPending} onClaim={() => claim.mutate()} />
					) : null}
					{won || full ? null : <HuntNowPanel hunt={hunt} />}
					{won && next ? <NextHunt next={next} /> : null}
				</div>
				<HuntPrize prize={hunt} />
			</div>
			<HuntSteps returnDays={returnDays} />
			{won ? (
				<div className="mx-auto max-w-3xl">
					<HuntCards held={held} hunt={hunt} />
				</div>
			) : (
				<div className={COLUMNS}>
					<HuntCards held={held} hunt={hunt} />
					<HuntStandings
						footer={
							hand ? <HuntLeaves hunt={hunt} leaves={hand.leaves} /> : null
						}
						hunt={hunt}
						viewer={me?.user.steamId}
					>
						<HuntHand
							failed={mine.isError && mine.data === undefined}
							held={held.length}
							loading={Boolean(me) && mine.isPending}
							onRetry={() => mine.refetch()}
							signedIn={Boolean(me)}
							total={hunt.cards.length}
						/>
					</HuntStandings>
				</div>
			)}
		</div>
	);
}

function HuntSkeleton() {
	return (
		<div className="space-y-10">
			<Skeleton className="h-14 max-w-sm rounded-xl" />
			<div className={COLUMNS}>
				<Skeleton className="h-72 rounded-2xl" />
				<Skeleton className="h-44 rounded-2xl lg:h-72" />
			</div>
			<Skeleton className="h-44 rounded-2xl" />
			<div className={COLUMNS}>
				<Skeleton className="h-[60rem] rounded-2xl" />
				<Skeleton className="h-96 rounded-2xl" />
			</div>
		</div>
	);
}

/**
 * The Hunt (#387): what to do now, how to play, who holds which
 * card and who is ahead. `cards` are the nine as they look, for before the first hunt.
 */
export function HuntPage({
	cards,
	initial,
}: {
	cards: readonly HuntCard[];
	/** The answer the server read; null when that failed. */
	initial: HuntAnswer | null;
}) {
	const query = useHunt(initial);
	// A failed refresh keeps what the server already read.
	const answer = query.data ?? initial;
	const hunt = answer?.hunt ?? null;
	const next = answer?.next ?? null;
	const returnDays = answer?.returnDays ?? null;
	return (
		<QueryState
			empty={<NoHunt cards={cards} next={next} returnDays={returnDays} />}
			error={answer ? null : query.error}
			errorTitle="Couldn't load the hunt"
			isEmpty={hunt === null}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<HuntSkeleton />}
		>
			{hunt ? (
				<Hunt
					hunt={hunt}
					key={hunt.number}
					next={next}
					returnDays={returnDays}
				/>
			) : null}
		</QueryState>
	);
}
