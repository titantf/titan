"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

/** Whether a row can still scroll back or on (for the arrow buttons). */
function useScrollEnds() {
	const ref = useRef<HTMLUListElement>(null);
	const [ends, setEnds] = useState({ end: true, start: true });
	const measure = useCallback(() => {
		const el = ref.current;
		if (!el) {
			return;
		}
		setEnds({
			end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
			start: el.scrollLeft <= 4,
		});
	}, []);
	useEffect(() => {
		const el = ref.current;
		if (!el) {
			return;
		}
		measure();
		const resize = new ResizeObserver(measure);
		resize.observe(el);
		el.addEventListener("scroll", measure, { passive: true });
		return () => {
			resize.disconnect();
			el.removeEventListener("scroll", measure);
		};
	}, [measure]);
	const page = (dir: 1 | -1) => {
		const el = ref.current;
		if (!el) {
			return;
		}
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		el.scrollBy({
			behavior: still ? "auto" : "smooth",
			left: dir * el.clientWidth * 0.9,
		});
	};
	return { ends, page, ref };
}

/**
 * A shelf of cover cards you browse sideways: a title in the display face,
 * one line on why these servers, and the cards in a row that snaps card by
 * card. Swipe on a phone (one and a half cards show), the arrows on a
 * desktop, Tab through the cards with a keyboard (the row follows focus).
 */
export function ServerShelf({
	id,
	title,
	note,
	count,
	children,
	className,
}: {
	id: string;
	title: string;
	note: string;
	count: number;
	/** The cards, each in its own `<li>`. */
	children: ReactNode;
	className?: string;
}) {
	const { ends, page, ref } = useScrollEnds();
	const headingId = `${id}-title`;
	return (
		<section
			aria-labelledby={headingId}
			className={cn("min-w-0 space-y-3", className)}
			id={id}
		>
			<div className="flex items-end justify-between gap-4">
				<div className="min-w-0">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id={headingId}
					>
						{title}
						<span className="ml-2 align-middle font-sans font-semibold text-muted-foreground text-sm normal-case tabular-nums">
							{count}
						</span>
					</h2>
					<p className="mt-1 text-muted-foreground text-sm">{note}</p>
				</div>
				<div className="hidden shrink-0 gap-1.5 md:flex">
					<Button
						aria-label={`Scroll ${title} back`}
						disabled={ends.start}
						onClick={() => page(-1)}
						size="icon"
						variant="outline"
					>
						<ChevronLeftIcon />
					</Button>
					<Button
						aria-label={`Scroll ${title} on`}
						disabled={ends.end}
						onClick={() => page(1)}
						size="icon"
						variant="outline"
					>
						<ChevronRightIcon />
					</Button>
				</div>
			</div>
			<ul className="server-shelf-row" ref={ref}>
				{children}
			</ul>
		</section>
	);
}
