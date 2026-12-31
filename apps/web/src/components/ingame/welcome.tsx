import "@/components/landing/landing.css";

import { updateLabel } from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";

import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";
import { DISPLAY, KICKER } from "@/components/landing/parts";
import { TitanMark } from "@/components/site/logo";
import {
	LiveTitle,
	liveServers,
	liveTotals,
	noLiveText,
} from "@/components/social/live-servers";
import { EXTERNAL_LINKS } from "@/lib/external-links";

import type { WelcomeData, WelcomeTile } from "./welcome-data";

/** One part of the line over the greeting, with the slash before it. */
const AFTER_SLASH =
	"relative pl-8 before:absolute before:left-0 before:w-8 before:text-center before:opacity-50 before:content-['/']";

/**
 * The page a player sees in the game's big MOTD panel after picking a team
 * (`/welcome`, @hype/contracts/ingame): who they are here, what is live right
 * now, the latest updates and the ways into the site. One screen at the panel's
 * 640:430, no scrolling; in an ordinary browser it is a normal page, and on a
 * phone the two halves stack.
 *
 * Light on purpose (#1262): the panel opens a second after a player spawns,
 * so the root layout serves this route without the site's client providers
 * or analytics, the links are plain anchors (next/link would prefetch every
 * one on join) and nothing here animates on a loop. In the panel the site's
 * scripts are not loaded at all (src/proxy.ts), so nothing here may need one.
 */

const FOCUS =
	"outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";

/** The tiles' colours, in order: the four TF2 teams, then ink and paper. */
const TILE_LOOKS = [
	"bg-[var(--tl-blu)] text-white",
	"bg-[var(--tl-red)] text-white",
	"bg-[var(--tl-ylw)] text-[var(--tl-ink)]",
	"bg-[var(--tl-grn)] text-[var(--tl-ink)]",
	"bg-[var(--tl-ink)] text-[var(--tl-cream)] dark:bg-[#232019]",
	"bg-[var(--tl-cream)] text-[var(--tl-ink)]",
] as const;

const DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

function Figure({ label, value }: { label: string; value: number }) {
	return (
		<div className="flex flex-col-reverse">
			<dt className="font-semibold text-xs uppercase leading-tight tracking-wider">
				{label}
			</dt>
			<dd
				className={cn(
					DISPLAY,
					"text-[clamp(2.25rem,7.5cqw,3.5rem)] leading-none"
				)}
			>
				<Num value={value} />
			</dd>
		</div>
	);
}

/** The Titan blue half: the greeting, the figures and a piece of community art. */
function Greeting({ data }: { data: WelcomeData }) {
	const { me, registered, servers, serversOpen } = data;
	const online = serversOpen ? liveServers(servers).length : 0;
	const figures = [
		...(me
			? [
					{ label: "your level", value: me.level },
					{ label: "your gems", value: me.gems },
				]
			: []),
		...(online > 0
			? [{ label: "playing right now", value: liveTotals(servers).players }]
			: []),
		...(!me && online > 0 ? [{ label: "servers online", value: online }] : []),
		...(me || registered === null
			? []
			: [{ label: "players signed up", value: registered }]),
	];
	return (
		<section className="@container relative isolate flex min-h-0 flex-col overflow-hidden bg-[var(--tl-titan)] text-[var(--tl-on-titan)]">
			<div aria-hidden="true" className="tl-stripe h-2 shrink-0" />
			<TitanMark className="pointer-events-none absolute top-4 -right-24 -z-10 h-[34rem] text-white/45" />
			<div className="px-[6cqw] pt-6">
				{/* Each slash stands before its words and left of the row's edge when
				    they start a new line, so none hangs at a line's end. */}
				<div className="overflow-hidden">
					<p
						className={cn(KICKER, "-ml-8 flex flex-wrap items-center gap-y-1")}
					>
						<span className="flex items-center gap-3 pl-8">
							<TitanMark className="h-9" />
							Titan
						</span>
						<span className={AFTER_SLASH}>Team Fortress 2</span>
						<span className={AFTER_SLASH}>Since 2015</span>
					</p>
				</div>
				<h1
					className={cn(
						DISPLAY,
						"mt-4 text-[clamp(2.4rem,11cqw,5.5rem)] leading-[0.88]"
					)}
				>
					{me ? "Welcome back," : "Hang out, and"}
					<br />
					<span className="mt-[0.08em] inline-block max-w-full -rotate-2 truncate rounded-[0.08em] bg-[var(--tl-on-titan)] px-[0.14em] pt-[0.04em] align-top text-[var(--tl-titan)] normal-case">
						{me ? me.name : "HAVE FUN."}
					</span>
				</h1>
				{figures.length > 0 ? (
					<dl className="mt-5 flex flex-wrap gap-x-9 gap-y-3">
						{figures.map((figure) => (
							<Figure key={figure.label} {...figure} />
						))}
					</dl>
				) : null}
			</div>
			<figure className="relative mx-[6cqw] mt-6 min-h-48 flex-1">
				{/* biome-ignore lint/performance/noImgElement: next/image is a client component and images are unoptimized; a 960px copy with the original for 4K panels is enough. */}
				<img
					alt="A cinema full of Team Fortress 2 mercenaries in 3D glasses, with popcorn and drinks, watching a film together."
					className="absolute inset-0 size-full rounded-t-[26px] object-cover object-top"
					decoding="async"
					fetchPriority="high"
					height={540}
					sizes="(min-width: 768px) 55vw, 100vw"
					src="/landing/movie-night-960.webp"
					srcSet="/landing/movie-night-960.webp 960w, /landing/movie-night.webp 1800w"
					width={960}
				/>
				<figcaption className="absolute bottom-3 left-3 rounded-full bg-black/75 px-3 py-1 font-semibold text-white text-xs">
					Movie night at Titan. Community SFM art.
				</figcaption>
			</figure>
		</section>
	);
}

function SectionHead({
	children,
	href,
	more,
}: {
	children: React.ReactNode;
	href: Route;
	more: string;
}) {
	return (
		<div className="flex items-center justify-between gap-3">
			<h2 className="flex items-center gap-2.5 font-display font-extrabold text-xl uppercase leading-none">
				{children}
			</h2>
			<a
				className={cn(
					"group inline-flex shrink-0 items-center gap-1 rounded-full font-bold text-sm underline-offset-4 hover:underline",
					FOCUS
				)}
				href={href}
			>
				{more}
				<ArrowRightIcon
					aria-hidden="true"
					className="size-4 transition-transform group-hover:translate-x-0.5"
				/>
			</a>
		</div>
	);
}

/** The three fullest servers, each row filled as far as the server is. */
function Live({ servers }: { servers: WelcomeData["servers"] }) {
	const live = liveServers(servers).slice(0, 3);
	return (
		<section>
			<SectionHead href="/servers" more="All servers">
				{live.length > 0 ? <LiveTitle data={servers} /> : "Servers"}
			</SectionHead>
			{live.length > 0 ? (
				<ul className="mt-2.5 space-y-1.5">
					{live.map((server) => {
						const players = server.state?.players ?? 0;
						const slots = server.state?.slots ?? 0;
						const fill = slots > 0 ? Math.min(100, (players / slots) * 100) : 0;
						return (
							<li
								className="relative isolate flex items-center gap-3 overflow-hidden rounded-xl bg-foreground/[0.06] px-3 py-1.5"
								key={server.id}
							>
								<span
									aria-hidden="true"
									className="absolute inset-y-0 left-0 -z-10 bg-[var(--tl-blu)]/30"
									style={{ width: `${fill}%` }}
								/>
								<Flag
									className="h-4 w-6"
									code={server.flagId || server.countryId}
								/>
								<span className="min-w-0 flex-1">
									<span className="block truncate font-semibold text-sm leading-tight">
										{server.state?.hostname || server.address}
									</span>
									<span className="block truncate text-foreground/70 text-xs">
										{server.state?.mapName ||
											server.state?.map ||
											"Loading map"}
									</span>
								</span>
								<span className="shrink-0 font-bold font-display text-sm">
									{players}
									<span className="font-medium text-foreground/75">
										/{slots}
									</span>
								</span>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="mt-2.5 rounded-xl bg-foreground/[0.06] px-3 py-2.5 text-foreground/75 text-sm">
					{noLiveText(servers)}
				</p>
			)}
		</section>
	);
}

/** The two newest entries of the Updates page. */
function Latest({ updates }: { updates: WelcomeData["updates"] }) {
	return (
		<section>
			<SectionHead href="/updates" more="All updates">
				Latest
			</SectionHead>
			<ul className="mt-2.5 space-y-1.5">
				{updates.map((update) => (
					<li key={update.id}>
						<a
							className={cn(
								"flex items-center gap-3 rounded-xl bg-foreground/[0.06] px-3 py-2 transition-colors hover:bg-foreground/[0.12]",
								FOCUS
							)}
							href={update.href}
						>
							{updateLabel(update.type) ? (
								<span className="shrink-0 rounded-full bg-[var(--tl-titan)] px-2 py-0.5 font-bold text-[var(--tl-on-titan)] text-xs uppercase tracking-wide">
									{updateLabel(update.type)}
								</span>
							) : null}
							<span className="min-w-0 flex-1 truncate font-semibold text-sm">
								{update.title}
							</span>
							<time
								className="shrink-0 text-foreground/65 text-xs"
								dateTime={update.date}
							>
								{DAY.format(new Date(update.date))}
							</time>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
}

function Tile({ look, tile }: { look: string; tile: WelcomeTile }) {
	const Icon = tile.icon;
	return (
		<li className="@container min-h-0">
			<a
				className={cn(
					"group relative isolate flex h-full flex-col overflow-hidden rounded-[18px] px-2.5 pt-3 pb-3 shadow-[0_14px_28px_-18px_rgb(0_0_0/0.6)] transition-transform hover:-translate-y-0.5",
					FOCUS,
					look
				)}
				href={tile.href}
			>
				<Icon
					aria-hidden="true"
					className="pointer-events-none absolute -right-[5cqw] -bottom-[9cqw] -z-10 size-[38cqw] -rotate-12 opacity-[0.16] lg:-right-[10cqw] lg:-bottom-[16cqw] lg:size-[72cqw]"
					strokeWidth={1.5}
				/>
				<span className="flex items-center justify-between">
					<Icon aria-hidden="true" className="size-6" strokeWidth={2.25} />
					<ArrowRightIcon
						aria-hidden="true"
						className="size-4 opacity-70 transition-transform group-hover:translate-x-0.5"
					/>
				</span>
				<span
					className={cn(
						DISPLAY,
						// The tile less its padding, over the width of the longest title
						// (Leaderboards): no word breaks in two.
						"mt-2.5 block text-[min(1.5rem,calc((100cqw-1.25rem)/9.6))] leading-[0.95]"
					)}
				>
					{tile.title}
				</span>
				<span className="mt-1 block font-medium text-xs leading-snug">
					{tile.line}
				</span>
			</a>
		</li>
	);
}

const CHIP = cn(
	"inline-flex h-9 items-center rounded-full bg-foreground/[0.08] px-4 font-bold text-sm transition-colors hover:bg-foreground/[0.16]",
	FOCUS
);

export function Welcome({ data }: { data: WelcomeData }) {
	return (
		<main className="titan-landing grid min-h-dvh bg-background text-foreground md:h-dvh md:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] md:overflow-hidden">
			<Greeting data={data} />
			<div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 py-5">
				{data.serversOpen ? <Live servers={data.servers} /> : null}
				{data.updates.length > 0 ? <Latest updates={data.updates} /> : null}
				<nav aria-label="Titan pages" className="flex min-h-0 flex-1 flex-col">
					<ul className="grid flex-1 auto-rows-fr grid-cols-2 gap-2.5 lg:grid-cols-3">
						{data.tiles.map((tile, index) => (
							<Tile
								key={tile.href}
								look={TILE_LOOKS[index % TILE_LOOKS.length] ?? TILE_LOOKS[0]}
								tile={tile}
							/>
						))}
					</ul>
					<ul className="mt-3.5 flex flex-wrap gap-2">
						<li>
							<a className={CHIP} href="/rules">
								Rules
							</a>
						</li>
						<li>
							<a className={CHIP} href="/commands">
								Commands
							</a>
						</li>
						<li>
							<a className={CHIP} href={EXTERNAL_LINKS.discord}>
								Discord
							</a>
						</li>
						<li>
							<a className={CHIP} href={EXTERNAL_LINKS.steamGroup}>
								Steam group
							</a>
						</li>
					</ul>
				</nav>
			</div>
		</main>
	);
}
