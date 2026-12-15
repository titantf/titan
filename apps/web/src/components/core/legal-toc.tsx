"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useState } from "react";

/** One numbered entry of a legal document's contents. */
export interface LegalTocItem {
	id: string;
	label: string;
}

/** A heading counts as read once its top passes this far down the window. */
const READ_LINE = 140;

/**
 * Which section is on screen: the last heading whose top has passed the read
 * line, the first one above them all, and the last one at the very bottom.
 */
function useActiveSection(ids: readonly string[]) {
	const [active, setActive] = useState(ids[0] ?? null);
	useEffect(() => {
		let frame = 0;
		const measure = () => {
			frame = 0;
			const atEnd =
				window.innerHeight + window.scrollY >=
				document.documentElement.scrollHeight - 4;
			let current = ids[0] ?? null;
			for (const id of ids) {
				const el = document.getElementById(id);
				if (el && el.getBoundingClientRect().top <= READ_LINE) {
					current = id;
				}
			}
			setActive(atEnd ? (ids.at(-1) ?? current) : current);
		};
		const onScroll = () => {
			if (!frame) {
				frame = requestAnimationFrame(measure);
			}
		};
		measure();
		window.addEventListener("scroll", onScroll, { passive: true });
		window.addEventListener("resize", onScroll);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", onScroll);
			window.removeEventListener("resize", onScroll);
		};
	}, [ids]);
	return active;
}

/**
 * The sticky contents beside the text from `xl`, as on Ryu's legal pages: the
 * numbered section names, each with a short tick that grows and darkens for
 * the section you are reading.
 */
export function LegalToc({ items }: { items: readonly LegalTocItem[] }) {
	const [ids] = useState(() => items.map((i) => i.id));
	const active = useActiveSection(ids);
	return (
		<ol className="space-y-1">
			{items.map((item) => {
				const on = item.id === active;
				return (
					<li key={item.id}>
						<a
							aria-current={on ? "location" : undefined}
							className={cn(
								"group flex items-start gap-3 rounded-lg py-1 text-[14px] leading-5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								on
									? "font-semibold text-foreground"
									: "text-muted-foreground hover:text-foreground"
							)}
							data-active={on ? "" : undefined}
							href={`#${item.id}`}
						>
							<span className="min-w-0 flex-1 text-pretty">{item.label}</span>
							<span
								aria-hidden="true"
								className={cn(
									"mt-2.5 h-[2px] shrink-0 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none",
									on
										? "w-6 bg-foreground"
										: "w-4 bg-muted-foreground/35 group-hover:w-5 group-hover:bg-muted-foreground/70"
								)}
							/>
						</a>
					</li>
				);
			})}
		</ol>
	);
}
