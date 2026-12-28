"use client";

import type { Legend } from "@hype/contracts/legends-hunt";
import type { LegendBossStats } from "@hype/contracts/legends-stats";
import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { Num } from "@/components/core/num";
import { profileHref } from "@/components/site/user-chip";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";
import { livePoll, retryUpTo } from "@/lib/query-policy";

import { BossBoard } from "./legends-boss-board";
import { BossBreakdowns, BossTimeline } from "./legends-boss-breakdown";
import {
	BOSS_VIEWS,
	type BossState,
	type BossView,
	bossSearch,
	readBossState,
} from "./legends-boss-url";
import { LegendsLoadFailed } from "./legends-load-failed";
import "./legends-boss-stats.css";

/** The stats change with every fold; a read a minute is plenty. */
const REFRESH_MS = 60_000;

const VIEW_LABEL: Record<BossView, string> = {
	breakdown: "Breakdown",
	players: "Players",
	time: "Over time",
};

type BossLegend = Pick<Legend, "name" | "numeral" | "slot" | "team">;

/** The boss stats' state in the URL, so Back and Forward bring it back. */
function useBossState(slots: number) {
	const params = useSearchParams();
	const pathname = usePathname();
	const router = useRouter();
	const state = readBossState(params, slots);
	const set = useCallback(
		(next: Partial<BossState>) => {
			const merged = { ...readBossState(params, slots), ...next };
			router.replace(
				`${pathname}${bossSearch(params.toString(), merged)}` as Route,
				{ scroll: false }
			);
		},
		[params, pathname, router, slots]
	);
	return [state, set] as const;
}

function Summary({ stats }: { stats: LegendBossStats }) {
	const blow = stats.finalBlow;
	const blowHref = profileHref(blow?.steamId);
	return (
		<dl className="rotl-boss-summary">
			<div>
				<dt>Players</dt>
				<dd>
					<Num value={stats.participants} />
				</dd>
			</div>
			<div>
				<dt>Damage</dt>
				<dd>
					<Num value={stats.totals.damage} />
				</dd>
			</div>
			{stats.beaten && blow ? (
				<div>
					<dt>Final blow</dt>
					<dd>
						{blowHref ? <Link href={blowHref}>{blow.name}</Link> : blow.name}
					</dd>
				</div>
			) : null}
		</dl>
	);
}

interface BossProps {
	legend: BossLegend;
	set: (next: Partial<BossState>) => void;
	state: BossState;
}

function BossBody(props: BossProps) {
	const { legend } = props;
	const hydrated = useHydrated();
	const { data, isError, refetch } = useQuery({
		queryFn: () =>
			api.get<LegendBossStats>(`/api/legends/stats/${legend.slot}`),
		queryKey: ["legends", "stats", legend.slot],
		refetchInterval: livePoll(REFRESH_MS),
		refetchIntervalInBackground: false,
		retry: retryUpTo(1),
	});
	// The fight news above reads the same stats, and may have them before this
	// part (in its own Suspense) hydrates: the first draw waits, like the
	// server's (React #418).
	if (!hydrated) {
		return <div aria-busy="true" className="rotl-boss-wait" />;
	}
	return (
		<BossShown {...props} data={data} failed={isError} onRetry={refetch} />
	);
}

/** The stats that were read last: a refresh that failed leaves them there. */
export function BossShown({
	data,
	failed,
	legend,
	onRetry,
	set,
	state,
}: BossProps & {
	data: LegendBossStats | undefined;
	failed: boolean;
	onRetry: () => unknown;
}) {
	if (!data) {
		return failed ? (
			<LegendsLoadFailed onRetry={onRetry} what="stats" />
		) : (
			<div aria-busy="true" className="rotl-boss-wait" />
		);
	}
	if (data.participants === 0) {
		return <p className="rotl-board-empty">No hits on {legend.name} yet.</p>;
	}
	return (
		<>
			<Summary stats={data} />
			<div className="rotl-boss-views scroll-fade-x">
				{BOSS_VIEWS.map((view) => (
					<button
						aria-pressed={state.view === view}
						className="rotl-boss-chip"
						key={view}
						onClick={() => set({ view })}
						type="button"
					>
						{VIEW_LABEL[view]}
					</button>
				))}
			</div>
			{state.view === "players" ? (
				<BossBoard
					order={state.order}
					set={set}
					slot={legend.slot}
					sort={state.sort}
				/>
			) : null}
			{state.view === "breakdown" ? <BossBreakdowns stats={data} /> : null}
			{state.view === "time" ? <BossTimeline stats={data} /> : null}
		</>
	);
}

/**
 * The boss stats of the hunt (#870, behind a toggle per #775): pick one of
 * the seven, then its full leaderboard (sortable, endless), its damage by
 * class, weapon, server and team, its damage over time, how many took part
 * and who landed the final blow, from GET /api/legends/stats/:slot. Its
 * state lives in the URL (legends-boss-url.ts).
 */
export function LegendsBossStats({
	defaultSlot,
	legends,
}: {
	defaultSlot: number;
	legends: readonly BossLegend[];
}) {
	const [state, set] = useBossState(Math.max(1, ...legends.map((l) => l.slot)));
	const open = state.slot !== null;
	const legend = legends.find((l) => l.slot === state.slot) ?? null;
	return (
		<section
			aria-labelledby="rotl-boss-title"
			className="rotl-board-card rotl-boss"
			id="boss-stats"
		>
			<header className="rotl-board-head">
				<h3 id="rotl-boss-title">Boss stats</h3>
				<button
					aria-controls="rotl-boss-body"
					aria-expanded={open}
					className="rotl-board-link"
					onClick={() => set(open ? { slot: null } : { slot: defaultSlot })}
					type="button"
				>
					{open ? "Hide" : "Show"}
					<ChevronDownIcon
						aria-hidden="true"
						className="size-4"
						data-open={open ? "" : undefined}
					/>
				</button>
			</header>
			{open ? (
				<div className="rotl-boss-body" id="rotl-boss-body">
					<div className="rotl-boss-picks scroll-fade-x">
						{legends.map((l) => (
							<button
								aria-pressed={l.slot === state.slot}
								className="rotl-boss-chip"
								data-team={l.team}
								key={l.slot}
								onClick={() => set({ slot: l.slot })}
								type="button"
							>
								<span aria-hidden="true">{l.numeral}</span> {l.name}
							</button>
						))}
					</div>
					{legend ? <BossBody legend={legend} set={set} state={state} /> : null}
				</div>
			) : null}
		</section>
	);
}
