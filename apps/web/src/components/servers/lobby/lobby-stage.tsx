"use client";

import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { useEffect, useState } from "react";

import { nextStep, previousStep } from "@/components/core/step-player/motion";
import { StepPlayer } from "@/components/core/step-player/step-player";
import type { Carousel } from "@/components/core/step-player/use-carousel";

import type { ModeKey } from "../modes";

/** Seconds a featured server stays on the stage. */
const STAGE_PACE = 7;

const STEP_KEYS: Partial<Record<string, typeof nextStep>> = {
	ArrowLeft: previousStep,
	ArrowRight: nextStep,
};

/** True while `ref` is on screen (the carousel only plays where it is seen). */
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
	const [on, setOn] = useState(true);
	useEffect(() => {
		const el = ref.current;
		if (!el) {
			return;
		}
		const watch = new IntersectionObserver(([entry]) =>
			setOn(entry?.isIntersecting ?? true)
		);
		watch.observe(el);
		return () => watch.disconnect();
	}, [ref]);
	return on;
}

export interface StageBackdrop {
	key: string;
	src: string;
}

/**
 * The lobby stage, the first screen: the cover of the server on the stage
 * fills it (it crossfades as the carousel moves), the live numbers sit top
 * left, YOU stand in the middle between the squad's flanks, the play panel
 * sits bottom right and the step player bottom centre. Layout only: every
 * part comes in as a slot. The arrow keys page the carousel while the stage
 * has focus; it plays only while on screen. It is always drawn dark (art
 * under it), in light and dark themes alike. Styles: servers-lobby.css.
 */
export function LobbyStage({
	stageRef,
	mode,
	backdrops,
	at,
	carousel,
	labelOf,
	numbers,
	left,
	you,
	right,
	panel,
}: {
	stageRef: RefObject<HTMLElement | null>;
	mode: ModeKey;
	backdrops: readonly StageBackdrop[];
	at: number;
	/** The featured carousel; null when fewer than two servers are featured. */
	carousel: Carousel | null;
	labelOf: (index: number) => string;
	numbers: ReactNode;
	left: ReactNode;
	you: ReactNode;
	right: ReactNode;
	panel: ReactNode;
}) {
	const onScreen = useOnScreen(stageRef);
	const count = backdrops.length;
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (!carousel || event.target !== event.currentTarget) {
			return;
		}
		const move = STEP_KEYS[event.key];
		const step = move ? move(at, count, true) : null;
		if (step !== null) {
			event.preventDefault();
			carousel.setStep(step);
		}
	};
	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the featured carousel's container takes focus and pages with the arrow keys (WAI-ARIA carousel pattern); the slide buttons work on their own
		<section
			aria-label="Lobby"
			className="lobby-stage dark"
			data-mode={mode}
			onKeyDown={onKeyDown}
			ref={stageRef}
			// The stage takes focus so the arrow keys can page the carousel.
			tabIndex={carousel ? 0 : -1}
			{...(carousel?.bind ?? {})}
		>
			<div aria-hidden="true" className="lobby-backdrops">
				{backdrops.map((b, i) => (
					// biome-ignore lint/performance/noImgElement: staff thumbnails live on any host
					<img
						alt=""
						className="lobby-backdrop"
						data-up={i === at ? "" : undefined}
						decoding="async"
						height={720}
						key={b.key}
						src={b.src}
						width={1280}
					/>
				))}
			</div>
			<span aria-hidden="true" className="lobby-scrim" />
			<div className="lobby-grid">
				<div className="lobby-area-numbers">{numbers}</div>
				<div className="lobby-area-left">{left}</div>
				<div className="lobby-area-you">{you}</div>
				<div className="lobby-area-right">{right}</div>
				<div className="lobby-area-panel">{panel}</div>
				{carousel && count > 1 ? (
					<div className="lobby-area-player">
						<StepPlayer
							className="text-white [--step-slab:oklch(0_0_0/0.5)]"
							hold={carousel.hold || !onScreen}
							label="Featured servers"
							labelOf={labelOf}
							onPlayingChange={carousel.setPlaying}
							onStepChange={carousel.setStep}
							pace={STAGE_PACE}
							playing={carousel.playing}
							size="md"
							step={at}
							steps={count}
						/>
					</div>
				) : null}
			</div>
		</section>
	);
}
