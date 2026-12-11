"use client";

import { useEffect, useId, useRef, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";

import {
	HatDisplay,
	ScrollIcon,
	Snowfall,
	WinterBackdrop,
} from "./winter-parts";
import styles from "./winter-scene.module.css";

const CONTRACTS = [1, 2, 3, 4, 5] as const;
const NONE: readonly boolean[] = CONTRACTS.map(() => false);

const START_LINE = "Five festive contracts. One hat. No shortcuts.";
/** What the hat thinks after one, two, three and four contracts. */
const TICK_LINES = [
	START_LINE,
	"One down. The hat does not look up.",
	"Two down. The hat remains on its stand, unimpressed.",
	"Three down. The plaque is starting to sweat.",
	"Four down. One more and the hat has to admit it.",
];
const DONE_LINE =
	"Santa Hat 2026, earned. It fits. It was always going to fit.";
const UNTICK_LINE = "Contract unticked. The hat saw that.";
const UNCROWN_LINE =
	"Contract unticked. The hat goes back on its stand. It saw that.";
const RESET_LINE =
	"The hat is back on its stand. Earn it again, it builds character.";
const SNOW_OFF_LINE =
	"Snow stopped. On the site, the off switch lives in Settings.";
const SNOW_ON_LINE =
	"Snow is back. It falls on titan from 1 December to 15 January.";
/** The first line while no festive contract is on offer: the snow alone. */
const SNOW_START_LINE = "Snow falls on titan from 1 December to 15 January.";

/** True while the element is on screen, so loops only run when seen. */
function useOnScreen<T extends Element>() {
	const ref = useRef<T | null>(null);
	const [onScreen, setOnScreen] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node) {
			return;
		}
		if (typeof IntersectionObserver === "undefined") {
			setOnScreen(true);
			return;
		}
		const watch = new IntersectionObserver(([entry]) => {
			setOnScreen(Boolean(entry?.isIntersecting));
		});
		watch.observe(node);
		return () => watch.disconnect();
	}, []);
	return [ref, onScreen] as const;
}

/**
 * Snow day: the titan fortress at night, Santa Hat 2026 on a display stand
 * and five festive contracts to tick. Tick all five and the hat drops onto
 * the merc's head. Snow falls by default and stops with one button, or on
 * its own when the browser asks for reduced motion. While the season's API
 * offers no festive contract (`festiveOpen` false) the hat, its contracts
 * and their lines stay out: the scene is the fortress in the snow.
 */
export function WinterScene({ festiveOpen }: { festiveOpen: boolean }) {
	const [root, live] = useOnScreen<HTMLDivElement>();
	const reduced = usePrefersReducedMotion();
	/** The visitor's own choice; until they make one, snow follows motion. */
	const [snowChoice, setSnowChoice] = useState<boolean | null>(null);
	const [ticked, setTicked] = useState<readonly boolean[]>(NONE);
	const [line, setLine] = useState(festiveOpen ? START_LINE : SNOW_START_LINE);
	const tallyId = useId();
	const done = ticked.filter(Boolean).length;
	const crowned = done === CONTRACTS.length;
	const snowing = snowChoice ?? !reduced;

	const toggleSnow = () => {
		setSnowChoice(!snowing);
		setLine(snowing ? SNOW_OFF_LINE : SNOW_ON_LINE);
	};

	const toggleContract = (index: number) => {
		const next = ticked.map((t, i) => (i === index ? !t : t));
		const count = next.filter(Boolean).length;
		setTicked(next);
		if (count === CONTRACTS.length) {
			setLine(DONE_LINE);
		} else if (next[index]) {
			setLine(TICK_LINES[count] ?? START_LINE);
		} else {
			setLine(crowned ? UNCROWN_LINE : UNTICK_LINE);
		}
	};

	const reset = () => {
		setTicked(NONE);
		setLine(RESET_LINE);
	};

	return (
		<div
			className={styles.root}
			data-live={live ? "" : undefined}
			data-snow={snowing ? "on" : "off"}
			ref={root}
		>
			<WinterBackdrop />

			<div className={styles.top}>
				<p aria-live="polite" className={styles.line} role="status">
					{line}
				</p>
				<div className={styles.buttons}>
					<button className={styles.button} onClick={toggleSnow} type="button">
						{snowing ? "Make it stop" : "Let it snow"}
					</button>
					{festiveOpen ? (
						<button
							className={styles.buttonQuiet}
							onClick={reset}
							type="button"
						>
							Reset
						</button>
					) : null}
				</div>
			</div>

			{festiveOpen ? (
				<>
					<div className={styles.stage}>
						<HatDisplay crowned={crowned} />
					</div>
					<FestiveContracts
						done={done}
						onToggle={toggleContract}
						tallyId={tallyId}
						ticked={ticked}
					/>
				</>
			) : null}

			<Snowfall />
		</div>
	);
}

/** The five festive contracts to tick, with the tally above them. */
function FestiveContracts({
	done,
	onToggle,
	tallyId,
	ticked,
}: {
	done: number;
	onToggle: (index: number) => void;
	tallyId: string;
	ticked: readonly boolean[];
}) {
	return (
		<div className={styles.contracts}>
			<p className={styles.tally} id={tallyId}>
				Festive contracts{" "}
				<span className={styles.tallyCount}>
					{done} of {CONTRACTS.length}
				</span>
			</p>
			<ul aria-labelledby={tallyId} className={styles.scrolls}>
				{CONTRACTS.map((n, i) => {
					const on = ticked[i] === true;
					return (
						<li key={n}>
							<button
								aria-label={`Festive contract ${n}`}
								aria-pressed={on}
								className={styles.scroll}
								onClick={() => onToggle(i)}
								type="button"
							>
								<ScrollIcon done={on} />
								<span aria-hidden="true" className={styles.scrollNo}>
									{n}
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</div>
	);
}
