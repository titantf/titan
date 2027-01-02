"use client";

import { type Level, stopWords } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { StepLine, StepNode, StepRail } from "./step-node";

export interface TimelineStop extends Level {
	/** Its reward or badge in the circle, in place of its number. */
	art?: ReactNode;
	big?: boolean;
	id: string;
	/** In place of 1, 2, 3 in the circle. */
	mark?: number;
	/** Straight above and straight below its node. */
	over?: ReactNode;
	under?: ReactNode;
}

/**
 * Stages side by side with their names and rewards (#7003). Nodes keep their
 * size: when they do not fit, the line scrolls sideways and opens on the
 * current one. With `lead` it starts at zero, and the stretch to the first
 * stage fills too.
 */
export function Timeline({
	className,
	label,
	lead,
	noun = "Stage",
	stops,
}: {
	className?: string;
	label: string;
	/** How far the first stage is, 0 to 1, for a line that starts at zero. */
	lead?: number;
	/** What one stage is called, for screen readers. */
	noun?: string;
	stops: readonly TimelineStop[];
}) {
	const box = useRef<HTMLDivElement>(null);
	const [scrolls, setScrolls] = useState(false);
	const ends = lead !== undefined;
	const last = stops.length - 1;
	const open = stops.findIndex(({ state }) => state !== "done");
	const at = open < 0 ? last : open;
	useEffect(() => {
		const el = box.current;
		const stop = el?.querySelectorAll<HTMLElement>(".tl-stop")[at];
		if (!(el && stop)) {
			return;
		}
		setScrolls(el.scrollWidth > el.clientWidth);
		const { left, width } = stop.getBoundingClientRect();
		el.scrollLeft +=
			left - el.getBoundingClientRect().left + width / 2 - el.clientWidth / 2;
	}, [at]);
	return (
		<div
			className={cn("tl-box scroll-fade-x", className)}
			ref={box}
			tabIndex={scrolls ? 0 : undefined}
		>
			<ol
				aria-label={label}
				className="tl-stops"
				data-ends={ends ? "" : undefined}
			>
				{stops.map((stop, i) => {
					const { art, big, id, mark = i + 1, over, under } = stop;
					const { reached, share, state } = stop;
					const into = i === 0 ? (lead ?? null) : (stops[i - 1]?.share ?? 0);
					const node = {
						art: art !== undefined,
						big: big || i === last,
						mark: art ?? mark,
						reached,
						share,
						state,
					};
					return (
						<li
							aria-current={state === "current" ? "step" : undefined}
							className="tl-stop"
							key={id}
						>
							<div className="tl-over">
								<span className="sr-only">
									{stopWords(noun, i + 1, stops.length, stop)}.{" "}
								</span>
								{over}
							</div>
							{ends ? (
								<span aria-hidden="true" className="tl-rail">
									<StepLine done={into === 1} fill={into} />
									<StepNode {...node} />
								</span>
							) : (
								<StepRail
									{...node}
									after={i === last ? null : share}
									before={into}
								/>
							)}
							<div className="tl-under">{under}</div>
						</li>
					);
				})}
			</ol>
		</div>
	);
}
