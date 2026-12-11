"use client";

import { useEffect, useRef, useState } from "react";

export interface NavStop {
	id: string;
	label: string;
	numeral?: string;
}

/**
 * The sticky chapter bar, like the tabs across the top of a Valve update
 * page: every chapter by name, the one on screen lit, and a thin gold line
 * that fills as you read. It appears once the hero has scrolled away.
 */
export function LegendsNav({ stops }: { stops: readonly NavStop[] }) {
	const [active, setActive] = useState<string | null>(null);
	const [shown, setShown] = useState(false);
	const bar = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLOListElement>(null);

	useEffect(() => {
		const hero = document.querySelector<HTMLElement>("#rotl-top");
		const sections = stops
			// biome-ignore lint/style/useDomQuerySelector: the id is data, and getElementById needs no CSS escaping for it
			.map((s) => document.getElementById(s.id))
			.filter((el): el is HTMLElement => el !== null);
		const heroWatch = new IntersectionObserver(
			([entry]) => setShown(!entry?.isIntersecting),
			{ threshold: 0.05 }
		);
		if (hero) {
			heroWatch.observe(hero);
		}
		// The chapter that holds the middle of the screen is the active one.
		const chapterWatch = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					if (e.isIntersecting) {
						setActive(e.target.id);
					}
				}
			},
			{ rootMargin: "-45% 0px -50% 0px" }
		);
		for (const el of sections) {
			chapterWatch.observe(el);
		}
		let frame = 0;
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const doc = document.documentElement;
				const max = doc.scrollHeight - window.innerHeight;
				const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
				bar.current?.style.setProperty("--rotl-read", String(p));
			});
		};
		window.addEventListener("scroll", onScroll, { passive: true });
		onScroll();
		return () => {
			heroWatch.disconnect();
			chapterWatch.disconnect();
			window.removeEventListener("scroll", onScroll);
			cancelAnimationFrame(frame);
		};
	}, [stops]);

	// Keep the lit tab in view on narrow screens.
	useEffect(() => {
		if (!active) {
			return;
		}
		const link = list.current?.querySelector<HTMLElement>(
			`[data-stop="${active}"]`
		);
		link?.scrollIntoView({ block: "nearest", inline: "center" });
	}, [active]);

	return (
		<nav
			aria-label="Chapters"
			className="rotl-nav"
			data-shown={shown ? "" : undefined}
		>
			<div className="rotl-nav-inner" ref={bar}>
				<a className="rotl-nav-home" href="#rotl-top">
					Return of the Legends
				</a>
				<ol className="rotl-nav-list" ref={list}>
					{stops.map((s) => (
						<li key={s.id}>
							<a
								aria-current={active === s.id ? "location" : undefined}
								className="rotl-nav-link"
								data-stop={s.id}
								href={`#${s.id}`}
							>
								{s.numeral ? (
									<span className="rotl-nav-numeral">{s.numeral}</span>
								) : null}
								{s.label}
							</a>
						</li>
					))}
				</ol>
				<span aria-hidden="true" className="rotl-nav-progress" />
			</div>
		</nav>
	);
}
