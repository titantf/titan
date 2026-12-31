import type { MyGuildPending } from "@hype/contracts/guilds";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CreateGuildDialog } from "@/components/guilds/create-guild-dialog";
import { PageContainer } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { GuildBanner } from "../banner/guild-banner";
import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { MedalBar } from "../hq/medal-bar";
import { guildVars, metalOf, TagPlate } from "../parts";
import type { BoardRow, GuildFlag, Medal } from "../types";
import { Suggestion } from "./suggestion-card";

// The leader in the middle and largest, then 2nd and 3rd beside it, 4th and
// 5th outside. Read out best first; the order on screen is CSS only.
const BUNTING = [
	"order-3 w-24 sm:w-36",
	"order-2 w-16 sm:w-24",
	"order-4 w-16 sm:w-24",
	"order-1 w-12 sm:w-16",
	"order-5 w-12 sm:w-16",
] as const;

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
		<li className="flex flex-col rounded-2xl bg-card p-4">
			<div
				aria-hidden="true"
				className="flex h-28 items-center justify-center overflow-hidden rounded-xl bg-tint px-4"
			>
				{children}
			</div>
			<h3 className="mt-4 font-display font-extrabold text-xl uppercase leading-none">
				{title}
			</h3>
			<p className="mt-1.5 text-muted-foreground text-sm">{line}</p>
		</li>
	);
}

const STEPS: { block: string; medal: Medal }[] = [
	{ block: "order-2 h-12", medal: "gold" },
	{ block: "order-1 h-8", medal: "silver" },
	{ block: "order-3 h-6", medal: "bronze" },
];

/** The board's podium, small: the leading guilds' own pennants. */
function SmallPodium({ flags }: { flags: GuildFlag[] }) {
	return (
		<div className="flex items-end gap-1.5 self-end">
			{STEPS.map(({ block, medal }, index) => {
				const flag = flags[index];
				return (
					<div
						className={cn("flex flex-col items-center", block.split(" ")[0])}
						key={medal}
					>
						{flag ? (
							<GuildBanner className="mb-1 w-6" flag={flag} size="sm" />
						) : null}
						<div
							className={cn(
								"flex w-14 justify-center rounded-t-md pt-1 font-display font-extrabold text-black/75 text-sm leading-none md:w-9 lg:w-14",
								block.split(" ")[1]
							)}
							style={{ backgroundColor: metalOf(medal).face }}
						>
							{index + 1}
						</div>
					</div>
				);
			})}
		</div>
	);
}

/**
 * /guilds/discover, for a player without a guild: the leading guilds' flags,
 * what a guild gives you today (drawn, one line each) and the guilds that
 * take new members now.
 */
export function JoinView({
	leaders,
	links,
	pending,
	signedIn,
	suggestions,
}: {
	/** The top of the board, at most five. */
	leaders: GuildFlag[];
	links: GuildLinks;
	/** The viewer's own open invites and requests. */
	pending: readonly MyGuildPending[];
	signedIn: boolean;
	suggestions: BoardRow[];
}) {
	const [first] = leaders;
	return (
		<PageContainer className="space-y-10">
			<GuildsNav current="join" links={links} />
			<header className="relative overflow-hidden rounded-3xl bg-card">
				<div className="flex flex-col-reverse items-center gap-x-8 gap-y-6 px-5 pb-7 lg:flex-row lg:items-start lg:px-9 lg:pb-0">
					<div className="min-w-0 flex-1 text-center lg:py-10 lg:text-left">
						<h1 className="text-balance font-display font-extrabold text-[clamp(2.5rem,11vw,4.25rem)] uppercase leading-[0.9]">
							Fly a flag
						</h1>
						<p className="mx-auto mt-3 max-w-sm text-[15px] text-muted-foreground lg:mx-0">
							Join a guild and play its weekly contracts together.
						</p>
						<div className="mt-5 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
							{signedIn ? (
								<>
									{suggestions.length > 0 ? (
										<a className={buttonVariants()} href="#open-guilds">
											Find a guild
										</a>
									) : null}
									<CreateGuildDialog />
								</>
							) : (
								<SteamSignInButton />
							)}
						</div>
					</div>
					{leaders.length > 0 ? (
						<ul
							aria-label="The leading guilds"
							className="flex items-start justify-center gap-2 sm:gap-3"
						>
							{leaders.slice(0, BUNTING.length).map((flag, index) => (
								<li className={BUNTING[index]} key={flag.id}>
									<Link
										className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
										href={`/guilds/${encodeURIComponent(flag.tag)}` as Route}
										prefetch={false}
									>
										<GuildBanner
											className="w-full drop-shadow-md"
											flag={flag}
											label
											size="md"
										/>
									</Link>
								</li>
							))}
						</ul>
					) : null}
				</div>
			</header>

			<section aria-labelledby="gives-title">
				<h2
					className="mb-4 font-display font-extrabold text-2xl uppercase leading-none"
					id="gives-title"
				>
					What a guild gives you
				</h2>
				<ul
					className="grid gap-4 md:grid-cols-3"
					style={guildVars(first?.color ?? "var(--brand)")}
				>
					<Gives
						line="Pick contracts for the week. Every run a member finishes fills the same bar."
						title="One bar, filled together"
					>
						<MedalBar
							className="w-full max-w-60"
							goal={100}
							progress={72}
							unit="percent"
						/>
					</Gives>
					<Gives
						line="A colour, an emblem and a tag of your own, on a page for your members."
						title="Your own banner"
					>
						{first ? (
							<div className="flex items-center gap-3">
								<GuildBanner className="w-14" flag={first} size="md" />
								<TagPlate flag={first} tag={first.tag} />
							</div>
						) : null}
					</Gives>
					<Gives
						line="Guilds rank by their members' season XP and weekly contract points. The first three stand on the podium."
						title="A place on the board"
					>
						<SmallPodium flags={leaders} />
					</Gives>
				</ul>
			</section>

			<section aria-labelledby="open-title" id="open-guilds">
				<div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="open-title"
					>
						Taking members now
					</h2>
					<Link
						className="font-medium text-sm underline-offset-4 hover:underline"
						href={links.board as Route}
					>
						See the whole board
					</Link>
				</div>
				{suggestions.length > 0 ? (
					<>
						<ul className="grid grid-cols-1 gap-x-4 gap-y-7 md:grid-cols-2 lg:grid-cols-3">
							{suggestions.map((row) => (
								<Suggestion
									key={row.guild.id}
									pending={
										pending.find(({ guild }) => guild.tag === row.guild.tag)
											?.kind ?? null
									}
									row={row}
									signedIn={signedIn}
								/>
							))}
						</ul>
						<p className="mt-4 text-muted-foreground text-sm">
							Contracts you finish in your first 24 hours do not count for the
							guild.
						</p>
					</>
				) : (
					<p className="rounded-xl bg-tint p-6 text-center text-muted-foreground text-sm">
						No guild has an open seat right now. Start your own.
					</p>
				)}
			</section>
		</PageContainer>
	);
}
