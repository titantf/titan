"use client";

import { COUNTED_MEMBERS } from "@hype/contracts/guilds-rules";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageContainer } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { GuildBanner } from "../banner/guild-banner";
import { BoardRows } from "../board/board-rows";
import { FairScore } from "../board/board-view";
import type { GuildLinks } from "../guilds-nav";
import { MedalBar } from "../hq/medal-bar";
import { TrophyArt } from "../hq/trophy-art";
import { guildVars } from "../parts";
import { RivalDrawing } from "../rules-drawn/small-drawings";
import type { BoardRow, GuildsBoard } from "../types";
import { Suggestion } from "./suggestion-card";

const BUNTING = [
	"w-12 sm:w-16",
	"w-16 sm:w-24",
	"w-24 sm:w-36",
	"w-16 sm:w-24",
	"w-12 sm:w-16",
];
/** Largest in the middle: the leader, then 2nd and 3rd beside it, 4th and 5th outside. */
const ORDER = [3, 1, 0, 2, 4];

function Gives({
	children,
	line,
	title,
}: {
	children: ReactNode;
	line: string;
	title: string;
}) {
	return (
		<li className="bg-card flex flex-col rounded-2xl border p-4">
			<div className="bg-tint flex h-24 items-center justify-center rounded-xl px-4">
				{children}
			</div>
			<h3 className="font-display mt-4 text-xl leading-none font-extrabold uppercase">
				{title}
			</h3>
			<p className="text-muted-foreground mt-1.5 text-sm">{line}</p>
		</li>
	);
}

/**
 * For a player without a guild: a row of flags, what a guild gives you
 * (drawn, one line each), three open guilds to join now, and the board.
 */
export function JoinView({
	board,
	hrefFor,
	joinedTag,
	links,
	onJoin,
	signedIn,
	suggestions,
}: {
	board: GuildsBoard;
	hrefFor: (tag: string) => string;
	/** The guild the player just joined (the other buttons go away). */
	joinedTag: string | null;
	links: GuildLinks;
	onJoin: (row: BoardRow) => void;
	signedIn: boolean;
	suggestions: BoardRow[];
}) {
	const flags = ORDER.map((i) => board.rows[i]?.guild).filter((f) => !!f);
	const [first, second] = board.rows;
	return (
		<PageContainer className="space-y-10">
			<header className="bg-card relative overflow-hidden rounded-3xl border">
				<div className="flex flex-col-reverse items-center gap-x-8 gap-y-6 px-5 pb-7 md:flex-row md:items-start md:px-9 md:pb-0">
					<div className="min-w-0 flex-1 text-center md:py-10 md:text-left">
						<p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
							Guilds
						</p>
						<h1 className="font-display mt-2 text-[clamp(2.5rem,11vw,4.25rem)] leading-[0.9] font-extrabold text-balance uppercase">
							Fly a flag
						</h1>
						<p className="text-muted-foreground mx-auto mt-3 max-w-sm text-[15px] md:mx-0">
							Join a guild and every round you play counts for it.
						</p>
						<div className="mt-5 flex flex-wrap items-center justify-center gap-2 md:justify-start">
							{signedIn ? (
								<a
									className={buttonVariants({ size: "lg" })}
									href="#open-guilds"
								>
									Find a guild
								</a>
							) : (
								<SteamSignInButton size="lg" />
							)}
							<Link
								className={buttonVariants({ size: "lg", variant: "outline" })}
								href={links.manage as Route}
							>
								Start your own
							</Link>
						</div>
					</div>
					<ul
						aria-label="The five leading guilds this week"
						className="-mt-px flex items-start justify-center gap-2 sm:gap-3"
					>
						{flags.map((flag, index) => (
							<li key={flag.id}>
								<GuildBanner
									className={cn("drop-shadow-md", BUNTING[index])}
									flag={flag}
									label
									size="md"
								/>
							</li>
						))}
					</ul>
				</div>
			</header>

			<section aria-labelledby="gives-title">
				<h2
					className="font-display mb-4 text-2xl leading-none font-extrabold uppercase"
					id="gives-title"
				>
					What a guild gives you
				</h2>
				<ul
					className="grid gap-4 md:grid-cols-3"
					style={guildVars(first?.guild.color ?? "var(--brand)")}
				>
					<Gives
						line="Shared weekly contracts. Each medal pays every member who helped."
						title="One bar, filled together"
					>
						<MedalBar
							className="w-full max-w-60"
							goal={300}
							progress={214}
							unit="rounds won"
						/>
					</Gives>
					<Gives
						line="A guild of your strength, head to head. The winner takes the cup."
						title="A rival every week"
					>
						<div className="flex items-center gap-4">
							{first ? (
								<RivalDrawing
									flag={first.guild}
									rival={second?.guild ?? null}
								/>
							) : null}
							<TrophyArt className="h-12 w-10" kind="rival-cup" />
						</div>
					</Gives>
					<Gives
						line="Cups, medals and levels that dress your banner. Looks only."
						title="A shelf to fill"
					>
						<div className="border-foreground/20 flex items-end border-b-[5px] px-2">
							<TrophyArt kind="week-1" />
							<TrophyArt kind="rival-cup" />
							<TrophyArt kind="gold-contract" />
							<TrophyArt kind="season" />
						</div>
					</Gives>
				</ul>
			</section>

			<section aria-labelledby="open-title" id="open-guilds">
				<div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
					<h2
						className="font-display text-2xl leading-none font-extrabold uppercase"
						id="open-title"
					>
						Open now
					</h2>
					<p className="text-muted-foreground text-sm">
						One click to join. Your points count after 24 hours.
					</p>
				</div>
				<ul className="grid gap-x-4 gap-y-7 md:grid-cols-3">
					{suggestions.map((row) =>
						joinedTag && joinedTag !== row.guild.tag ? null : (
							<Suggestion
								joined={joinedTag === row.guild.tag}
								key={row.guild.id}
								onJoin={onJoin}
								row={row}
								signedIn={signedIn}
							/>
						)
					)}
				</ul>
			</section>

			<section aria-labelledby="board-title" className="space-y-4">
				<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
					<h2
						className="font-display text-2xl leading-none font-extrabold uppercase"
						id="board-title"
					>
						This week's board
					</h2>
					<Link
						className="text-sm font-medium underline-offset-4 hover:underline"
						href={links.board as Route}
					>
						See the whole board
					</Link>
				</div>
				<FairScore
					line={`A guild's score is its best ${COUNTED_MEMBERS} members, so a small guild can win.`}
				/>
				<BoardRows
					hrefFor={hrefFor}
					mine={null}
					rows={board.rows.slice(0, 5)}
					scoreLabel="Points"
					showOpen
					startAt={1}
				/>
			</section>
		</PageContainer>
	);
}
