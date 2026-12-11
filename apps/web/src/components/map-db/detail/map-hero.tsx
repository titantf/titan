"use client";

import type { MapCreator, MapMode, MapShot } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import type { KeyboardEvent } from "react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import {
	MediaViewer,
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

import { safeTint } from "../shared/map-cover";
import { ModeChip } from "../shared/mode-chip";
import { cameraCaption } from "./format";
import { HeroControls, HeroCreators } from "./hero-parts";

const SLIDE_MS = 7000;
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
	const query = window.matchMedia(REDUCED);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

/** True under prefers-reduced-motion; true on the server too (no autoplay before hydration). */
function useReducedMotion(): boolean {
	return useSyncExternalStore(
		subscribeReduced,
		() => window.matchMedia(REDUCED).matches,
		() => true
	);
}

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
	const [index, setIndex] = useState(0);
	const [paused, setPaused] = useState(false);
	const [held, setHeld] = useState(false);
	const [viewing, setViewing] = useState(false);
	const reduced = useReducedMotion();
	const autoplay = count > 1 && !reduced && !paused && !held && !viewing;

	useEffect(() => {
		if (!autoplay) {
			return;
		}
		const timer = setInterval(() => setIndex((i) => (i + 1) % count), SLIDE_MS);
		return () => clearInterval(timer);
	}, [autoplay, count]);

	const go = useCallback(
		(next: number) => setIndex(((next % count) + count) % count),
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
			go(next);
		}
	};

	const active = shots[index] ?? null;
	const caption = cameraCaption(active?.camera);
	const tint = safeTint(active?.tint);

	return (
		<MediaViewer
			items={shots.map((shot, i) => ({
				id: shot.id,
				src: shot.url,
				width: shot.width || undefined,
				height: shot.height || undefined,
				alt: shotAlt(shot, i, title),
				caption: cameraCaption(shot.camera) || undefined,
			}))}
			onOpenChange={setViewing}
			onValueChange={(id) => {
				const at = shots.findIndex((shot) => shot.id === id);
				if (at >= 0) {
					setIndex(at);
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
					"focus-visible:ring-ring relative isolate overflow-hidden rounded-2xl bg-neutral-950 outline-none focus-visible:ring-3",
					count > 0
						? "aspect-[4/3] sm:aspect-video lg:aspect-[21/9]"
						: "aspect-[5/2] sm:aspect-[4/1]"
				)}
				onBlur={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget)) {
						setHeld(false);
					}
				}}
				onFocus={() => setHeld(true)}
				onKeyDown={onKeyDown}
				onPointerEnter={() => setHeld(true)}
				onPointerLeave={() => setHeld(false)}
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
							shot={shot}
							title={title}
						/>
					))
				)}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
				/>
				<div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-4 sm:p-6 lg:p-8">
					<ModeChip className="self-start" mode={mode} onMedia />
					<h1 className={TITLE}>{title}</h1>
					<p className="flex flex-wrap items-center gap-x-2 text-sm text-white/80">
						<span>{name}</span>
						{creators.length > 0 ? <HeroCreators creators={creators} /> : null}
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
					<p className="absolute top-3 right-3 rounded-md bg-black/55 px-2 py-1 text-xs text-white sm:top-auto sm:right-6 sm:bottom-6">
						{caption}
					</p>
				) : null}
			</section>
		</MediaViewer>
	);
}

function shotAlt(shot: MapShot, index: number, title: string): string {
	const caption = cameraCaption(shot.camera);
	return caption ? `${title}: ${caption}` : `${title}, picture ${index + 1}`;
}

function Slide({
	shot,
	index,
	count,
	active,
	title,
}: {
	shot: MapShot;
	index: number;
	count: number;
	active: boolean;
	title: string;
}) {
	const tint = safeTint(shot.tint);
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
				className="focus-visible:ring-ring block size-full overflow-hidden outline-none focus-visible:ring-3 focus-visible:ring-inset"
				itemId={shot.id}
			>
				{(imageRef) => (
					// biome-ignore lint/performance/noImgElement: map pictures come from media.titan.tf and staff-pasted hosts
					<img
						alt={shotAlt(shot, index, title)}
						className={`size-full object-cover ${VIEWER_THUMB}`}
						decoding="async"
						fetchPriority={index === 0 ? "high" : "low"}
						height={shot.height || 1080}
						loading={index === 0 ? "eager" : "lazy"}
						ref={imageRef}
						src={shot.url}
						width={shot.width || 1920}
					/>
				)}
			</ViewerTrigger>
		</fieldset>
	);
}
