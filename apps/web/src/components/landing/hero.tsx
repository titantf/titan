import { cn } from "@hype/ui/lib/utils";
import { Num } from "@/components/core/num";
import { SeasonalSeparator } from "@/components/seasonal/seasonal-separator";
import { TitanMark } from "@/components/site/logo";
import { Settled } from "@/components/site/settled";
import { JoinButton } from "./join-button";
import type { LandingViewer } from "./landing-reads";
import { DISPLAY, KICKER, LANDING_BAND, TextLink } from "./parts";

/** The front page's first band: the pitch, the two ways in, the live figures. */

function HeroFigure({ label, value }: { label: string; value: number }) {
	return (
		<div className="flex flex-col-reverse items-center justify-end">
			<dt className="font-semibold @md:text-xs text-[11px] uppercase leading-tight tracking-wider">
				{label}
			</dt>
			<dd
				className={cn(DISPLAY, "text-[clamp(2.5rem,7cqw,4rem)] leading-none")}
			>
				<Num value={value} />
			</dd>
		</div>
	);
}

export function Hero({
	live,
	registered,
	serversOpen,
	viewer,
}: {
	/** Null while they are not known, or the servers are off: no made-up 0. */
	live: { players: number; servers: number } | null;
	registered: number | null;
	/** The API's `servers` switch: while it is off nothing here leads to /servers. */
	serversOpen: boolean;
	/** Signed in (the landing at /about): their profile instead of sign-in. */
	viewer: LandingViewer | null;
}) {
	const figures = [
		...(live
			? [
					{ label: "playing right now", value: live.players },
					{ label: "servers online", value: live.servers },
				]
			: []),
		...(registered === null
			? []
			: [{ label: "players signed up", value: registered }]),
	];
	return (
		<section
			className={cn(
				"relative isolate overflow-hidden bg-[var(--tl-titan)] text-[var(--tl-on-titan)]",
				LANDING_BAND
			)}
		>
			<div aria-hidden="true" className="tl-stripe h-2" />
			{/* The lights hang at every width: smaller on a phone, never dropped. */}
			<SeasonalSeparator className="block" drift={false} edge="top" />
			{/* The mark, oversized and cropped by the edge. Decoration only. */}
			<TitanMark className="tl-float pointer-events-none absolute top-8 -right-16 -z-10 @3xl:block hidden h-[38rem] text-white/45" />
			{/* One centred column at every width; the lead and the figures keep a
			    readable width, the headline takes the room it needs. */}
			<div className="flex flex-col items-center @2xl:px-10 px-5 @2xl:pt-7 pt-3 text-center">
				<p
					className={cn(
						KICKER,
						"flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
					)}
				>
					<TitanMark className="h-10" />
					<span>Titan</span>
					<span className="@lg:inline hidden opacity-50">/</span>
					<span className="@lg:inline hidden">Team Fortress 2</span>
					<span className="opacity-50">/</span>
					<span>Since 2015</span>
				</p>
				<h1
					className={cn(
						DISPLAY,
						// 9cqw: "and have fun." stays one line in the page column, on a tablet too.
						"mt-5 text-[clamp(2.4rem,9cqw,8.75rem)] leading-[0.88]"
					)}
				>
					Hang out,
					<br />
					and{" "}
					<span className="mt-[0.06em] inline-block -rotate-2 rounded-[0.08em] bg-[var(--tl-on-titan)] px-[0.14em] pt-[0.04em] text-[var(--tl-titan)]">
						have fun.
					</span>
				</h1>
				<p className="mt-7 max-w-xl font-medium text-[clamp(1.05rem,2.4cqw,1.3rem)] leading-snug">
					A diverse range of original, custom and continuously evolving Team
					Fortress 2 experiences. You need better time management, because you
					will be having too much fun.
				</p>
				<div className="mt-7 flex flex-wrap items-center justify-center gap-3">
					<JoinButton to="profile" viewer={viewer} />
					{serversOpen ? (
						<TextLink href="/servers">Browse servers</TextLink>
					) : null}
				</div>
				{viewer ? null : (
					<p className="mt-4 max-w-md text-balance font-semibold text-sm leading-snug">
						Free community servers for Team Fortress 2. The game is free on
						Steam and runs on a computer.
					</p>
				)}
				{figures.length > 0 ? (
					// Each figure is as wide as its own number and label, and the row
					// wraps: three equal columns could not hold "295,910".
					<dl className="mt-9 flex w-full max-w-3xl flex-wrap justify-center @2xl:gap-x-12 gap-x-6 gap-y-4">
						{figures.map((figure) => (
							<HeroFigure key={figure.label} {...figure} />
						))}
					</dl>
				) : null}
			</div>
			<figure className="relative @2xl:mx-10 mx-3 mt-9">
				{/* The page's LCP element, so fetchpriority="high". A phone takes the
				    960px copy: the full picture shares its line with the stylesheet. */}
				<Settled>
					{/* biome-ignore lint/performance/noImgElement: images are unoptimized, so next/image would send every screen the full picture */}
					<img
						alt="A cinema full of Team Fortress 2 mercenaries in 3D glasses, with popcorn and drinks, watching a film together."
						className="h-auto w-full rounded-t-[26px]"
						decoding="async"
						fetchPriority="high"
						height={1013}
						sizes="(min-width: 1280px) 1050px, 100vw"
						src="/landing/movie-night.webp"
						srcSet="/landing/movie-night-960.webp 960w, /landing/movie-night.webp 1800w"
						width={1800}
					/>
				</Settled>
				<figcaption className="absolute @2xl:bottom-4 bottom-3 @2xl:left-4 left-3 rounded-full bg-black/75 px-3 py-1 font-semibold text-white text-xs">
					Movie night at Titan. Community SFM art.
				</figcaption>
			</figure>
		</section>
	);
}
