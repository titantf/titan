"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

export interface DocsTocItem {
	/** 2 for a section (`##`), 3 for a part of one (`###`). */
	depth: number;
	title: ReactNode;
	/** `#id` of the heading. */
	url: string;
}

/** A heading counts as reached once it is this close to the top, in px. */
const REACHED = 140;

/** The id of the last heading the reader has scrolled to, or null above all. */
function useReached(ids: string[]): string | null {
	const [reached, setReached] = useState<string | null>(null);
	const key = ids.join("\n");

	useEffect(() => {
		const list = key ? key.split("\n") : [];
		let frame = 0;
		const read = () => {
			frame = 0;
			let last: string | null = null;
			for (const id of list) {
				const heading = document.getElementById(id);
				if (heading && heading.getBoundingClientRect().top <= REACHED) {
					last = id;
				}
			}
			setReached(last);
		};
		const onScroll = () => {
			if (frame === 0) {
				frame = requestAnimationFrame(read);
			}
		};
		read();
		// Capture, so a scroll of any box on the page counts, not only the window.
		document.addEventListener("scroll", onScroll, {
			capture: true,
			passive: true,
		});
		window.addEventListener("resize", onScroll);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("scroll", onScroll, { capture: true });
			window.removeEventListener("resize", onScroll);
		};
	}, [key]);

	return reached;
}

function Items({
	items,
	onPick,
	reached,
}: {
	items: DocsTocItem[];
	/** Called when a section is picked (the folded list closes). */
	onPick?: () => void;
	reached?: string | null;
}) {
	return (
		<ul className="space-y-0.5">
			{items.map((item) => {
				const current = reached ? item.url === `#${reached}` : false;
				return (
					<li key={item.url}>
						<a
							aria-current={current ? "location" : undefined}
							className={cn(
								"relative block rounded-full py-1 pointer-coarse:py-[14px] pr-2 text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
								item.depth > 2 ? "pl-7" : "pl-4",
								current
									? "font-semibold text-foreground before:absolute before:top-1/2 before:left-0 before:h-4 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-brand"
									: "text-muted-foreground"
							)}
							href={item.url}
							onClick={onPick}
						>
							{item.title}
						</a>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * "On this page" beside the article on a wide screen: the page's sections,
 * with the one being read marked in the reader's accent colour.
 */
export function DocsToc({ items }: { items: DocsTocItem[] }) {
	const reached = useReached(items.map((item) => item.url.slice(1)));
	return (
		<nav aria-label="On this page">
			<p className="pb-2 pl-4 font-bold text-muted-foreground text-xs">
				On this page
			</p>
			<Items items={items} reached={reached} />
		</nav>
	);
}

/**
 * The same list for a narrower screen, folded under the page title: it opens
 * in place and closes again when a section is picked.
 */
export function DocsTocFold({
	className,
	items,
}: {
	className?: string;
	items: DocsTocItem[];
}) {
	const [open, setOpen] = useState(false);
	return (
		<nav
			aria-label="On this page"
			className={cn("rounded-2xl bg-card", className)}
		>
			<button
				aria-expanded={open}
				className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left font-semibold text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setOpen(!open)}
				type="button"
			>
				On this page
				<ChevronDownIcon
					aria-hidden="true"
					className={cn(
						"size-4 text-muted-foreground transition-transform",
						open && "rotate-180"
					)}
				/>
			</button>
			{open ? (
				<div className="px-1 pb-3">
					<Items items={items} onPick={() => setOpen(false)} />
				</div>
			) : null}
		</nav>
	);
}
