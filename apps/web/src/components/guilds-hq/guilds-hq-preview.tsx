"use client";

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { BannerSheet } from "./banner/banner-sheet";
import { BoardView } from "./board/board-view";
import type { GuildLinks } from "./guilds-nav";
import { HqView } from "./hq/hq-view";
import { JoinView } from "./join/join-view";
import { ResultsView } from "./results/results-view";
import { pick, pin, play } from "./sample/sample-actions";
import { sampleBoard } from "./sample/sample-guilds";
import type { HqState } from "./sample/sample-hq";
import { HQ_STATES, sampleHq } from "./sample/sample-hq";
import { sampleResults } from "./sample/sample-results";
import type { BoardPeriod, HqActions } from "./types";
import { MEDAL_NAMES } from "./words";

export const VIEWS = ["hq", "board", "results", "join", "banners"] as const;
export type PreviewView = (typeof VIEWS)[number];

export const STATES = [
	{ id: "member", label: "Member" },
	{ id: "officer", label: "Officer, pick open" },
	{ id: "gold", label: "Gold reached" },
	{ id: "bad", label: "Bad week" },
	{ id: "ended", label: "Week ended" },
	{ id: "new", label: "New guild" },
	{ id: "none", label: "No guild" },
	{ id: "signed-out", label: "Signed out" },
] as const;
export type PreviewState = (typeof STATES)[number]["id"];

const VIEW_LABELS: Record<PreviewView, string> = {
	banners: "Banner sheet",
	board: "Board",
	hq: "HQ",
	join: "Join",
	results: "Results",
};

const BASE = "/guilds-hq-preview";
const url = (view: PreviewView, state: PreviewState): Route =>
	`${BASE}?view=${view}&state=${state}` as Route;

const isHqState = (state: string): state is HqState =>
	(HQ_STATES as readonly string[]).includes(state);

/**
 * The guild pages on sample data (dev preview, no API call). "Play an
 * hour" moves the contracts, the points and the log on; an officer's pick,
 * a pin, joining and claiming all change the sample the way the server would.
 */
export function GuildsHqPreview({
	now,
	state,
	view,
}: {
	/** Start of the current hour, computed once on the server. */
	now: number;
	state: PreviewState;
	view: PreviewView;
}) {
	const inGuild = state !== "none" && state !== "signed-out";
	const [sample, setSample] = useState(() =>
		sampleHq(now, isHqState(state) ? state : "member")
	);
	const [results, setResults] = useState(() => sampleResults(now));
	const [claiming, setClaiming] = useState(false);
	const [period, setPeriod] = useState<BoardPeriod>("week");
	const [joinedTag, setJoinedTag] = useState<string | null>(null);

	const links: GuildLinks = {
		board: url("board", state),
		hq: inGuild ? url("hq", state === "ended" ? "member" : state) : null,
		manage: "/guilds/SAP",
		results: inGuild ? url("results", "ended") : null,
	};
	const hrefFor = () =>
		url("hq", inGuild && state !== "ended" ? state : "member");
	const board = sampleBoard(period, {
		inGuild,
		myScore: inGuild ? (sample.hq.standing?.score ?? 0) : undefined,
		myYesterday: sample.hq.standing?.positionYesterday,
	});

	const actions: HqActions = {
		onPick: (optionId) => {
			const option = sample.hq.offer?.options.find((o) => o.id === optionId);
			setSample((s) => pick(s, optionId));
			toast.success(
				`${option?.title ?? "Contract"} is this week's third contract`
			);
		},
		onPin: (contractId, pinned) => setSample((s) => pin(s, contractId, pinned)),
	};
	const playHour = () => {
		const { medals, next } = play(sample);
		setSample(next);
		for (const { contract, medal } of medals) {
			toast.success(`${MEDAL_NAMES[medal]} reached on ${contract}`);
		}
	};

	let page = <BannerSheet />;
	if (view === "hq") {
		page = <HqView actions={actions} hq={sample.hq} links={links} />;
	} else if (view === "board") {
		page = (
			<BoardView
				accent={inGuild ? sample.hq.guild.color : undefined}
				board={board}
				hrefFor={hrefFor}
				links={links}
				onPeriodChange={setPeriod}
				period={period}
			/>
		);
	} else if (view === "results") {
		page = (
			<ResultsView
				claiming={claiming}
				links={links}
				onClaim={() => {
					setClaiming(true);
					setTimeout(() => {
						const paid = results.rewards.filter((l) => l.earned && l.medal);
						const credits = paid.reduce((sum, l) => sum + l.credits, 0);
						setResults((r) => ({ ...r, claimed: true }));
						setClaiming(false);
						toast.success("Rewards claimed", {
							description: `${formatCredits(credits)} was added to your credits.`,
						});
					}, 500);
				}}
				results={results}
			/>
		);
	} else if (view === "join") {
		const week = sampleBoard("week", { inGuild: false });
		page = (
			<JoinView
				board={week}
				hrefFor={hrefFor}
				joinedTag={joinedTag}
				links={links}
				onJoin={(row) => {
					setJoinedTag(row.guild.tag);
					toast.success(`You joined ${row.guild.name}`, {
						description: "Your points count for it from this time tomorrow.",
					});
				}}
				signedIn={state !== "signed-out"}
				suggestions={week.rows
					.filter((r) => r.joinMode === "open" && r.memberCount < 45)
					.slice(0, 3)}
			/>
		);
	}

	return (
		<>
			<div className="bg-tint border-b px-4 py-2 text-xs">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
					<span className="font-semibold">Sample data</span>
					<span className="flex flex-wrap gap-1">
						{VIEWS.map((v) => (
							<Link
								aria-current={v === view ? "page" : undefined}
								className="hover:bg-tint-strong aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground rounded-full px-2 py-0.5"
								href={url(v, state)}
								key={v}
							>
								{VIEW_LABELS[v]}
							</Link>
						))}
					</span>
					<span className="flex flex-wrap gap-1">
						{STATES.map((s) => (
							<Link
								aria-current={s.id === state ? "page" : undefined}
								className="hover:bg-tint-strong aria-[current=page]:bg-foreground aria-[current=page]:text-background rounded-full px-2 py-0.5"
								href={`${BASE}?state=${s.id}` as Route}
								key={s.id}
							>
								{s.label}
							</Link>
						))}
					</span>
					{view === "hq" ? (
						<Button onClick={playHour} size="xs" variant="outline">
							Play an hour
						</Button>
					) : null}
				</div>
			</div>
			{page}
		</>
	);
}
