"use client";

import { cn } from "@hype/ui/lib/utils";
import { DownloadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { TitanMark } from "@/components/site/logo";
import type { ColourKey } from "./data";
import { COLOURS, ZIP, ZIP_SIZE } from "./data";

/* ---------------------------------- hero ---------------------------------- */

export const TRY_ON: ColourKey[] = [
	"titan",
	"black",
	"paper",
	"red",
	"yellow",
	"green",
];

export function Hero() {
	const [key, setKey] = useState<ColourKey>("titan");
	const colour = COLOURS[key];
	const markRef = useRef<HTMLDivElement>(null);

	// The sword leans a little towards the pointer. Off for reduced motion.
	useEffect(() => {
		const el = markRef.current;
		if (!el) {
			return;
		}
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			return;
		}
		const host = el.closest("section");
		if (!host) {
			return;
		}
		function move(event: PointerEvent) {
			if (!(el && host)) {
				return;
			}
			const box = host.getBoundingClientRect();
			const x = (event.clientX - box.left) / box.width - 0.5;
			const y = (event.clientY - box.top) / box.height - 0.5;
			el.style.transform = `perspective(900px) rotateY(${(x * 14).toFixed(2)}deg) rotateX(${(-y * 10).toFixed(2)}deg)`;
		}
		function leave() {
			if (el) {
				el.style.transform = "";
			}
		}
		host.addEventListener("pointermove", move);
		host.addEventListener("pointerleave", leave);
		return () => {
			host.removeEventListener("pointermove", move);
			host.removeEventListener("pointerleave", leave);
		};
	}, []);

	return (
		<section
			aria-labelledby="brand-title"
			className="relative isolate overflow-hidden rounded-3xl transition-[background-color,color] duration-500 ease-out"
			style={{ backgroundColor: colour.hex, color: colour.ink }}
		>
			{/* A huge cropped sword behind everything: the page's one illustration. */}
			<TitanMark className="pointer-events-none absolute -right-[12%] -bottom-[38%] h-[150%] opacity-[0.07] md:h-[170%]" />

			<div className="relative grid items-center gap-8 px-6 pt-8 pb-7 md:grid-cols-[1.15fr_1fr] md:gap-4 md:px-12 md:py-14">
				<div className="order-2 space-y-5 md:order-1">
					<p className="font-semibold text-xs uppercase tracking-[0.2em] opacity-75">
						Press and creators
					</p>
					<h1
						className="font-display font-extrabold text-[clamp(2.5rem,9vw,4.75rem)] uppercase leading-[0.88]"
						id="brand-title"
					>
						titan.tf
						<br />
						brand kit
					</h1>
					<p className="max-w-md text-[16px] leading-relaxed opacity-85">
						The sword, the colours and the type. Free to use in videos, streams,
						fan art, server lists and press about Titan.
					</p>
					<div className="flex flex-wrap items-center gap-3">
						<a
							className="inline-flex h-11 items-center gap-2 rounded-xl px-4 font-semibold text-[15px] transition-transform hover:-translate-y-px focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-current/40 active:translate-y-px"
							download
							href={ZIP}
							style={{ backgroundColor: colour.ink, color: colour.hex }}
						>
							<DownloadIcon aria-hidden="true" className="size-4" />
							Download everything
						</a>
						<span className="text-sm opacity-70">ZIP, {ZIP_SIZE}</span>
					</div>

					<fieldset className="space-y-2 pt-2">
						<legend className="mb-2 font-medium text-xs uppercase tracking-[0.16em] opacity-70">
							Try it on
						</legend>
						<div className="flex flex-wrap gap-2">
							{TRY_ON.map((k) => {
								const c = COLOURS[k];
								const on = k === key;
								return (
									<button
										aria-pressed={on}
										className={cn(
											"flex h-8 items-center gap-2 rounded-full pr-3 pl-1 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-current/40",
											on ? "bg-current/20" : "bg-current/8 hover:bg-current/14"
										)}
										key={k}
										onClick={() => setKey(k)}
										type="button"
									>
										<span
											aria-hidden="true"
											className="size-6 rounded-full"
											style={{
												backgroundColor: c.hex,
												boxShadow: `inset 0 0 0 2px ${on ? colour.ink : "transparent"}`,
											}}
										/>
										<span style={{ color: colour.ink }}>{c.name}</span>
									</button>
								);
							})}
						</div>
					</fieldset>
				</div>

				<div className="order-1 flex justify-center md:order-2">
					<div
						className="transition-transform duration-300 ease-out will-change-transform"
						ref={markRef}
					>
						<TitanMark className="h-44 md:h-[26rem]" />
					</div>
				</div>
			</div>
		</section>
	);
}
