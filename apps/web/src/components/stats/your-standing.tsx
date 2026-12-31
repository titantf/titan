"use client";

import type { BoardScope, PlayerStanding } from "@hype/contracts/stats-regions";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { retryLostConnection } from "@/lib/query-policy";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { boardHref, scopeName, standingOnBoard } from "./board-scope";

const PANEL = "mb-3 rounded-lg px-4 py-3";

/** Layout only: ranked on whichever board is open, never shown. */
function sampleStanding(scope: BoardScope): PlayerStanding {
	const rank = { rank: 1284, total: 48_210 };
	return {
		country: scope.kind === "country" ? scope.country : null,
		ranking: { country: rank, overall: rank, region: rank },
		region: scope.kind === "global" ? null : scope.region,
		score: 182_450,
		steamId: "",
	};
}

/** The viewer's rank on this board, or the board they are ranked on instead. */
function StandingPanel({
	basePath,
	scope,
	standing,
}: {
	basePath: string;
	scope: BoardScope;
	standing: PlayerStanding;
}) {
	const where = scopeName(scope);
	const { elsewhere, rank } = standingOnBoard(scope, standing);
	if (!rank) {
		return (
			<div
				className={`${PANEL} flex flex-wrap items-center justify-between gap-2 bg-tint text-sm`}
			>
				<p>{elsewhere?.text}</p>
				{elsewhere ? (
					<Button
						nativeButton={false}
						render={
							<Link
								href={boardHref(basePath, elsewhere.scope) as Route}
								scroll={false}
							/>
						}
						size="sm"
						variant="secondary"
					>
						Open {elsewhere.label}
					</Button>
				) : null}
			</div>
		);
	}
	return (
		<section
			aria-label="Your rank"
			className={`${PANEL} flex flex-wrap items-center gap-x-4 gap-y-1 bg-brand/10`}
		>
			<p className="font-display font-extrabold text-3xl uppercase tabular-nums leading-none">
				<span className="sr-only">Your rank: </span>#<Num value={rank.rank} />
			</p>
			<div className="min-w-0 text-sm">
				<p className="font-medium">
					{scope.kind === "global"
						? "You, on the Career board"
						: `You, in ${where}`}
				</p>
				<p className="text-[13px] text-muted-foreground tabular-nums">
					of {countLabel(rank.total, "player")}, with{" "}
					<CurrencyAmount amount={standing.score} currency="xp" />. Players with
					the same XP share a rank.
				</p>
			</div>
		</section>
	);
}

/**
 * The viewer's own place on the board they are looking at, pinned above the
 * table: their rank in this scope, or (when they belong to another region or
 * country) where they are ranked instead. Read from GET
 * /api/stats/leaderboards/me, so the board itself stays the same cached page
 * for everyone.
 */
export function YourStanding({
	basePath,
	callbackURL,
	scope,
}: {
	basePath: string;
	/** Where to come back to after signing in (this board with its scope). */
	callbackURL: string;
	scope: BoardScope;
}) {
	const me = useMe();
	const signedIn = Boolean(me.data);
	const standing = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<PlayerStanding>("/api/stats/leaderboards/me"),
		queryKey: ["stats", "leaderboards", "me"],
		retry: retryLostConnection,
		staleTime: 60_000,
	});
	const sample = useMemo(() => sampleStanding(scope), [scope]);

	if (me.isPending) {
		// Holds the line's place, so the table under it does not move.
		return (
			<p
				aria-hidden
				className={`${PANEL} invisible bg-tint text-[13px] text-muted-foreground`}
			>
				Sign in with Steam to see your own rank on this board.
			</p>
		);
	}
	if (!signedIn) {
		return (
			<p className={`${PANEL} bg-tint text-[13px] text-muted-foreground`}>
				<a
					className="font-medium text-foreground underline underline-offset-2"
					href={steamSignInUrl(callbackURL)}
				>
					Sign in with Steam
				</a>{" "}
				to see your own rank on this board.
			</p>
		);
	}
	if (standing.isLoadingError) {
		return (
			<div
				className={`${PANEL} flex flex-wrap items-center justify-between gap-2 bg-tint text-sm`}
				role="alert"
			>
				<p>Your rank could not be loaded.</p>
				<Button
					onClick={() => standing.refetch()}
					size="sm"
					variant="secondary"
				>
					Try again
				</Button>
			</div>
		);
	}

	return (
		<SkeletonOf
			data={standing.isPending ? null : standing.data}
			label="Loading your rank"
			sample={sample}
		>
			{(value) => (
				<StandingPanel basePath={basePath} scope={scope} standing={value} />
			)}
		</SkeletonOf>
	);
}
