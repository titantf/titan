"use client";

import { MoveHorizontalIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * The soft panel a diagram of the docs sits on. A diagram wider than the
 * column (on a phone it keeps its size, so its text stays readable) scrolls
 * sideways: it starts at its middle, where a flow begins, and a hint under it
 * says that it scrolls.
 */
export function DiagramPanel({ children }: { children: ReactNode }) {
	const scroller = useRef<HTMLDivElement>(null);
	const [wide, setWide] = useState(false);

	useEffect(() => {
		const element = scroller.current;
		if (element === null) {
			return;
		}
		let centred = false;
		const measure = () => {
			const overflows = element.scrollWidth > element.clientWidth + 1;
			setWide(overflows);
			if (overflows && !centred) {
				centred = true;
				element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
			}
			if (!overflows) {
				centred = false;
			}
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		if (element.firstElementChild) {
			observer.observe(element.firstElementChild);
		}
		return () => observer.disconnect();
	}, []);

	return (
		<figure className="not-prose my-6 rounded-2xl bg-card">
			<div className="overflow-x-auto overscroll-x-contain p-4" ref={scroller}>
				{children}
			</div>
			{wide ? (
				<figcaption className="flex items-center justify-center gap-1.5 pb-3 text-muted-foreground text-xs">
					<MoveHorizontalIcon aria-hidden="true" className="size-3.5" />
					Swipe sideways
				</figcaption>
			) : null}
		</figure>
	);
}
