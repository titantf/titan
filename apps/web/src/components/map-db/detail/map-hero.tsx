"use client";

import type { MapCreator, MapMode, MapShot } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import { type KeyboardEvent, useCallback, useEffect, useState } from "react";

import {
	MediaViewer,
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";
import { Settled } from "@/components/site/settled";
import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";
import { mapHeroSources } from "@/lib/art-src";
import { safeTint } from "../shared/map-cover";
import { ModeChip } from "../shared/mode-chip";
import { cameraCaption, uploadCredit } from "./format";
import { HeroControls, HeroCreators } from "./hero-parts";
import { HERO_START, heroAt, heroLoads } from "./hero-slides";

const SLIDE_MS = 7000;
/** A picture starts to load this long before its turn. */
const LOAD_AHEAD_MS = 2500;

/**
 * The keyboard is on the pictures. A click leaves the focus there too, which
 * is no reason to hold them once the pointer is gone.
 */
const keyboardOn = (pictures: Element): boolean =>
	pictures.matches(":focus-visible") ||
	pictures.querySelector(":focus-visible") !== null;

const TITLE =
	"text-balance font-display font-extrabold text-[clamp(2rem,8.5vw,4.25rem)] text-white uppercase leading-[0.92] drop-shadow-sm";

/**
 * The top of the map page: the mapper's camera shots as a slow crossfade
 * (dots, arrow keys, a pause button; still under reduced motion, and while
 * the pointer or focus is on it), the title, mode and creators. A map with no
 * shots shows TF2's painting of its mode. A click on a shot opens it in the
 * site's image viewer, where paging moves the hero along.
 */
export function MapHero({
	shots,
	title,
	name,
	mode,
	creators,
	painting,
}: {
	shots: MapShot[];
	title: string;
	name: string;
	mode: MapMode;
	creators: MapCreator[];
	painting: string;
}) {
	const count = shots.length;
	const [place, setPlace] = useState(HERO_START);
	const { index } = place;
	/** The picture whose time is nearly over, so the next one loads. */
	const [endingAt, setEndingAt] = useState<number | null>(null);
	const [paused, setPaused] = useState(false);
	const [held, setHeld] = useState(false);
	const [viewing, setViewing] = useState(false);
	const reduced = usePrefersReducedMotion();
	const autoplay = count > 1 && !reduced && !paused && !held && !viewing;

	useEffect(() => {
		if (!autoplay) {
			return;
		}
		const load = setTimeout(() => setEndingAt(index), SLIDE_MS - LOAD_AHEAD_MS);
		const move = setTimeout(
			() => setPlace((at) => heroAt(at, index + 1, count)),
			SLIDE_MS
		);
		return () => {
			clearTimeout(load);
			clearTimeout(move);
		};
	}, [autoplay, count, index]);

	const go = useCallback(
		(next: number) => setPlace((at) => heroAt(at, next, count)),
		[count]
	);

	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		const moves: Record<string, number> = {
			ArrowLeft: index - 1,
			ArrowRight: index + 1,
			End: count - 1,
			Home: 0,
		};
		const next = moves[event.key];
		if (count > 1 && next !== undefined) {
			event.preventDefault();
			// The picture in focus is about to hide: the region keeps the keyboard.
			if ((event.target as Element).closest("fieldset")) {
				event.currentTarget.focus({ preventScroll: true });
			}
			go(next);
		}
	};

	const active = shots[index] ?? null;
	// An uploaded picture's credit goes in the author line, not the caption chip.
	const credit = uploadCredit(active);
	const caption = credit ? null : cameraCaption(active?.camera);
	const tint = safeTint(active?.tint);

	return (
		<MediaViewer
			items={shots.map((shot, i) => ({
				id: shot.id,
				src: shot.url,
				width: shot.width || undefined,
				height: shot.height || undefined,
				alt: shotAlt(shot, i, title),
				caption:
					uploadCredit(shot) ?? (cameraCaption(shot.camera) || undefined),
			}))}
			onOpenChange={setViewing}
			onValueChange={(id) => {
				const at = shots.findIndex((shot) => shot.id === id);
				if (at >= 0) {
					go(at);
				}
			}}
			value={active?.id}
		>
			{/* The carousel region takes focus so arrow keys move the pictures (APG carousel). */}
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: arrow keys and hover pause the carousel */}
			<section
				aria-label={count > 1 ? `Pictures of ${title}` : undefined}
				aria-roledescription={count > 1 ? "carousel" : undefined}
				className={cn(
					"relative isolate rounded-2xl bg-neutral-950 outline-none focus-visible:ring-3 focus-visible:ring-ring",
					count > 0
						? "aspect-[4/3] overflow-hidden sm:aspect-video lg:aspect-[21/9]"
						: "grid aspect-[5/2] grid-cols-1 overflow-clip sm:aspect-[4/1]"
				)}
				onBlur={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget)) {
						setHeld(event.currentTarget.matches(":hover"));
					}
				}}
				onFocus={() => setHeld(true)}
				onKeyDown={onKeyDown}
				onPointerEnter={() => setHeld(true)}
				onPointerLeave={(event) => setHeld(keyboardOn(event.currentTarget))}
				style={tint ? { backgroundColor: tint } : undefined}
				tabIndex={count > 1 ? 0 : undefined}
			>
				{count === 0 ? (
					// biome-ignore lint/performance/noImgElement: legacy asset route, fixed 512 x 128 art
					<img
						alt=""
						className="absolute inset-y-0 left-0 h-full w-auto max-w-none object-cover object-left"
						height={128}
						src={painting}
						width={512}
					/>
				) : (
					shots.map((shot, i) => (
						<Slide
							active={i === index}
							count={count}
							index={i}
							key={shot.id}
							loads={heroLoads(i, place, {
								count,
								held,
								soon: endingAt === index,
							})}
							shot={shot}
							title={title}
						/>
					))
				)}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
				/>
				{/* From lg the title shares a row with the controls, so a long one
				    wraps beside them. Below lg they are in the top corner. The low
				    box without a picture grows with the words, so it is a grid that
				    clips: a hidden overflow would keep it low. */}
				<div
					className={cn(
						"pointer-events-none flex items-end gap-4 p-4 sm:p-6 lg:p-8",
						count > 0 ? "absolute inset-0" : "relative"
					)}
				>
					<div className="pointer-events-auto flex min-w-0 flex-1 flex-col gap-2">
						<ModeChip className="self-start" mode={mode} onMedia />
						<h1 className={TITLE}>{title}</h1>
						<p className="flex flex-wrap items-center gap-x-2 text-sm text-white/80">
							<span>{name}</span>
							{creators.length > 0 ? (
								<HeroCreators creators={creators} />
							) : null}
							{credit ? (
								<span className="max-sm:basis-full sm:before:mr-2 sm:before:content-['·']">
									{credit}
								</span>
							) : null}
						</p>
					</div>
					{count > 1 ? (
						<HeroControls
							autoplay={autoplay}
							caption={caption}
							count={count}
							go={go}
							index={index}
							paused={paused}
							reduced={reduced}
							setPaused={setPaused}
						/>
					) : null}
					{count === 1 && caption ? (
						<p className="absolute top-3 right-3 rounded-md bg-black/55 px-2 py-1 text-white text-xs lg:static lg:shrink-0">
							{caption}
						</p>
					) : null}
				</div>
			</section>
		</MediaViewer>
	);
}

function shotAlt(shot: MapShot, index: number, title: string): string {
	const caption = uploadCredit(shot) ? null : cameraCaption(shot.camera);
	return caption ? `${title}: ${caption}` : `${title}, picture ${index + 1}`;
}

function Slide({
	shot,
	index,
	count,
	active,
	loads,
	title,
}: {
	shot: MapShot;
	index: number;
	count: number;
	active: boolean;
	/** Only a few do at a time (heroLoads). */
	loads: boolean;
	title: string;
}) {
	const tint = safeTint(shot.tint);
	const { phone, src, srcSet } = mapHeroSources(shot.url);
	return (
		<fieldset
			aria-hidden={active ? undefined : true}
			aria-label={`${index + 1} of ${count}`}
			aria-roledescription="slide"
			className={cn(
				"absolute inset-0 transition-opacity duration-[1600ms] ease-in-out",
				active ? "opacity-100" : "opacity-0"
			)}
			inert={!active}
			style={tint ? { backgroundColor: tint } : undefined}
		>
			<ViewerTrigger
				aria-label={`Open ${shotAlt(shot, index, title)}`}
				className="block size-full overflow-hidden outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
				itemId={shot.id}
			>
				{(imageRef) =>
					loads ? (
						<Settled>
							<picture className="contents">
								{phone ? (
									<source media="(max-width: 440px)" srcSet={phone} />
								) : null}
								<img
									alt={shotAlt(shot, index, title)}
									className={`size-full object-cover ${VIEWER_THUMB}`}
									decoding="async"
									fetchPriority={index === 0 ? "high" : "low"}
									height={shot.height || 1080}
									loading={index === 0 ? "eager" : "lazy"}
									ref={imageRef}
									src={src}
									srcSet={srcSet}
									width={shot.width || 1920}
								/>
							</picture>
						</Settled>
					) : null
				}
			</ViewerTrigger>
		</fieldset>
	);
}
