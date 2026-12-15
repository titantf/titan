"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpRightIcon, DownloadIcon } from "lucide-react";
import Link from "next/link";

import { TitanMark } from "@/components/site/logo";
import { PageHeader } from "@/components/site/page-header";

import {
	ICONS,
	INK,
	LOCKUPS,
	MARKS,
	MASK,
	TITAN,
	WALLS,
	ZIP,
	ZIP_SIZE,
} from "./data";
import { Hero } from "./hero";
import { AssetTile, Rule, SectionTitle, Swatch } from "./parts";

/**
 * The brand kit page. Every file it offers lives in `public/brand/kit` and in
 * `public/brand/kit/titan-brand-kit.zip`; both are built from the same mark
 * geometry as `components/site/logo.tsx` (see `public/brand/kit/README.txt`).
 */

/* ---------------------------------- page ---------------------------------- */

export function BrandKit() {
	return (
		<>
			<div className="space-y-6">
				<PageHeader
					actions={
						<>
							<span className="text-muted-foreground text-sm">
								ZIP, {ZIP_SIZE}
							</span>
							<Button nativeButton={false} render={<a download href={ZIP} />}>
								<DownloadIcon data-icon="inline-start" />
								Download everything
							</Button>
						</>
					}
					className="pb-0"
					description="The sword, the colours and the type. Free to use in videos, streams, fan art, server lists and press about Titan."
					title="Brand kit"
				/>
				<Hero />
			</div>

			<nav
				aria-label="On this page"
				className="-mt-8 flex flex-wrap gap-2 md:-mt-12"
			>
				{[
					["#logo", "Logo"],
					["#icons", "Icons"],
					["#colour", "Colour"],
					["#type", "Type"],
					["#usage", "Usage"],
					["#wallpapers", "Wallpapers"],
				].map(([href, label]) => (
					<a
						className="rounded-full bg-tint px-3 py-1.5 font-medium text-sm transition-colors hover:bg-tint-strong"
						href={href}
						key={href}
					>
						{label}
					</a>
				))}
			</nav>

			<section className="scroll-mt-20">
				<SectionTitle id="logo" kicker="01, The mark" title="The sword">
					A sword whose cross guard is the T of Titan. It is always one colour
					on a plain fill. Every file is a vector, so use the SVG whenever you
					can.
				</SectionTitle>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{MARKS.map((a) => (
						<AssetTile asset={a} key={a.name} />
					))}
				</div>
				<div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{LOCKUPS.map((a) => (
						<AssetTile asset={a} key={a.name} />
					))}
				</div>
			</section>

			<section className="scroll-mt-20">
				<SectionTitle id="icons" kicker="02, Icons" title="Tiles and badges">
					The sword set on a filled square or circle, sized for profile pictures
					and app icons. PNGs are 1024 px.
				</SectionTitle>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{ICONS.map((a) => (
						<AssetTile asset={a} key={a.name} />
					))}
				</div>
			</section>

			<section className="scroll-mt-20">
				<SectionTitle id="colour" kicker="03, Colour" title="Titan blue">
					The game's own titanblue chat colour. It is a light, bright blue, so
					it takes ink on top, never white. The team colours are for highlights
					and charts. Click a colour to copy it.
				</SectionTitle>
				<div className="rounded-3xl bg-card p-1.5">
					<div className="grid auto-rows-fr grid-cols-2 gap-1.5 md:grid-cols-4">
						<Swatch big k="titan" />
						<Swatch k="ink" />
						<Swatch k="black" />
						<Swatch k="paper" />
						<Swatch k="red" />
					</div>
					<div className="mt-1.5 grid grid-cols-2 gap-1.5 md:grid-cols-4">
						<Swatch k="yellow" />
						<Swatch k="green" />
					</div>
				</div>
			</section>

			<section className="scroll-mt-20">
				<SectionTitle id="type" kicker="04, Type" title="Two typefaces">
					Both are free under the SIL Open Font License.
				</SectionTitle>
				<div className="grid gap-3 md:grid-cols-[1.3fr_1fr]">
					<div className="flex flex-col justify-between gap-8 rounded-2xl bg-card p-6 md:p-8">
						<p className="font-display font-extrabold text-[clamp(2.75rem,10vw,6rem)] uppercase leading-[0.85]">
							Titan
							<br />
							<span className="text-brand-text">.TF</span>
						</p>
						<div className="flex flex-wrap items-end justify-between gap-3">
							<div>
								<p className="font-semibold">Mona Sans</p>
								<p className="text-muted-foreground text-sm">
									Extra Bold, wide, uppercase. Titles, the wordmark and big
									numbers.
								</p>
							</div>
							<a
								className="inline-flex h-7 items-center gap-1 rounded-md bg-tint px-2 font-medium text-xs hover:bg-tint-strong"
								href="https://github.com/github/mona-sans"
								rel="noopener noreferrer"
								target="_blank"
							>
								Get Mona Sans
								<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
							</a>
						</div>
					</div>
					<div className="flex flex-col justify-between gap-8 rounded-2xl bg-card p-6 md:p-8">
						<p className="text-[clamp(1.25rem,3vw,1.6rem)] leading-snug">
							Join a server, find your squad, climb the board. Body text,
							buttons and anything you read for longer than a glance.
						</p>
						<div className="flex flex-wrap items-end justify-between gap-3">
							<div>
								<p className="font-semibold">Hanken Grotesk</p>
								<p className="text-muted-foreground text-sm">
									Regular and Semibold. Body text.
								</p>
							</div>
							<a
								className="inline-flex h-7 items-center gap-1 rounded-md bg-tint px-2 font-medium text-xs hover:bg-tint-strong"
								href="https://fonts.google.com/specimen/Hanken+Grotesk"
								rel="noopener noreferrer"
								target="_blank"
							>
								Get Hanken Grotesk
								<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
							</a>
						</div>
					</div>
				</div>
			</section>

			<section className="scroll-mt-20">
				<SectionTitle id="usage" kicker="05, Usage" title="Keep it sharp">
					Leave room around the sword equal to the width of its pommel ring, and
					keep it at least 16 px tall on screen or 6 mm in print.
				</SectionTitle>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					<Rule bg={TITAN} fg={INK} label="One colour on a plain fill." ok>
						<TitanMark className="h-28" />
					</Rule>
					<Rule
						bg="linear-gradient(rgb(0 0 0 / 0.45), rgb(0 0 0 / 0.45)), url(/landing/headquarters.webp) center / cover"
						fg="#FFFFFF"
						label="White over a darkened photo or scene."
						ok
					>
						<TitanMark className="h-28" />
					</Rule>
					<Rule bg={INK} fg={TITAN} label="Titan blue on ink or black." ok>
						<TitanMark className="h-28" />
					</Rule>
					<Rule
						bg={TITAN}
						fg="#FFFFFF"
						label="White on Titan blue. It disappears."
						ok={false}
					>
						<TitanMark className="h-28" />
					</Rule>
					<Rule
						bg="#000000"
						fg="#FFFFFF"
						label="Stretched, squashed or rotated."
						ok={false}
					>
						<div className="flex items-center gap-8">
							<TitanMark className="h-24 scale-x-150" />
							<TitanMark className="h-24 rotate-[24deg]" />
						</div>
					</Rule>
					<Rule
						bg="#000000"
						label="Gradients, glows or outlines added."
						ok={false}
					>
						<div
							aria-hidden="true"
							style={{
								...MASK,
								background:
									"linear-gradient(160deg, #ff7ad9, #8b5cf6 50%, #22d3ee)",
								filter: "drop-shadow(0 0 14px #a855f7)",
							}}
						/>
					</Rule>
				</div>
			</section>

			<section className="scroll-mt-20">
				<SectionTitle
					id="wallpapers"
					kicker="06, Wallpapers"
					title="For your desk"
				>
					Desktop at 3840 x 2160 and phone at 1290 x 2796.
				</SectionTitle>
				<div className="grid grid-cols-2 items-end gap-3 md:grid-cols-[2fr_2fr_1fr_1fr]">
					{WALLS.map((w) => (
						<a
							className="group col-span-2 overflow-hidden rounded-2xl bg-card p-1.5 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring data-[phone=true]:col-span-1 md:col-span-1"
							data-phone={w.phone}
							download
							href={w.href}
							key={w.href}
						>
							<div
								className={cn(
									"flex items-center justify-center overflow-hidden rounded-xl transition-transform duration-300 group-hover:scale-[1.02]",
									w.phone ? "aspect-[1290/2796]" : "aspect-video"
								)}
								style={{ backgroundColor: w.bg, color: w.fg }}
							>
								<TitanMark
									className={w.phone ? "h-[19%]" : "h-1/2"}
									small={w.phone}
								/>
							</div>
							<div className="flex items-center justify-between gap-2 p-3 text-sm">
								<span className="font-medium">{w.name}</span>
								<DownloadIcon
									aria-hidden="true"
									className="size-4 text-muted-foreground"
								/>
							</div>
						</a>
					))}
				</div>
			</section>

			<section className="grid gap-3 md:grid-cols-2">
				<div className="flex flex-col gap-3 rounded-2xl bg-card p-6">
					<p className="font-display font-extrabold text-lg uppercase">
						Using it
					</p>
					<p className="text-muted-foreground text-sm">
						Use the kit freely for videos, streams, fan art, server lists and
						news about Titan. Please don't use it to make something look
						official when it isn't, or put it on merchandise you sell without
						asking us first.
					</p>
					<Link
						className="mt-auto inline-flex h-8 w-fit items-center gap-1.5 rounded-lg bg-tint px-3 font-medium text-sm hover:bg-tint-strong"
						href="/support"
					>
						Ask us about something else
					</Link>
				</div>
				<div className="flex flex-col gap-3 rounded-2xl bg-card p-6">
					<p className="font-display font-extrabold text-lg uppercase">
						Older logos
					</p>
					<p className="text-muted-foreground text-sm">
						The logos from earlier Titan eras, including the seasonal variants,
						are kept in the old press kit.
					</p>
					<a
						className="mt-auto inline-flex h-8 w-fit items-center gap-1.5 rounded-lg bg-tint px-3 font-medium text-sm hover:bg-tint-strong"
						href="https://www.dropbox.com/sh/7tz5o6cy5912kkv/AACzrSHxziykO98DD8uYliT1a?dl=0"
						rel="noopener noreferrer"
						target="_blank"
					>
						Open the old press kit
						<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
					</a>
				</div>
			</section>
		</>
	);
}
