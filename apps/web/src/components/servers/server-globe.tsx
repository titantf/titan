"use client";

/**
 * "Where Titan plays": the server lobby's world band. The globe (the site's
 * MapLibre map, components/maps) with one pin per server location, beating
 * where people are playing, with your ping on it once measured. It first
 * faces the place nearest you. Beside it, the same places as a list you can
 * pick from (the keyboard and phone way in). Picking a place, on the globe or
 * in the list, turns the globe to it and tells the lobby (`onPick`), which
 * narrows the shelves to that place; picking it again clears it.
 *
 * Plain props: the lobby's data container passes `places()` from
 * browser-model.ts.
 */
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { GlobeMap } from "@/components/maps/globe-map";
import { countLabel } from "@/lib/format";

import type { Place } from "./browser-model";
import { PingBars } from "./ping-meter";
import { globeCenter, placePins } from "./server-globe-model";

const EYEBROW =
	"font-display font-extrabold text-[11px] text-muted-foreground uppercase tracking-[0.14em]";

export function ServerGlobe({
	places,
	picked,
	onPick,
	className,
}: {
	places: readonly Place[];
	/** The place the lobby is narrowed to, by code. */
	picked: string | null;
	onPick: (code: string | null) => void;
	className?: string;
}) {
	// Where it faces is decided once, so a ping arriving does not swing it.
	const [center] = useState(() => globeCenter(places));
	const players = places.reduce((n, p) => n + p.players, 0);
	const toggle = (code: string) => onPick(code === picked ? null : code);

	if (places.length === 0) {
		return null;
	}
	return (
		<section
			aria-labelledby="server-globe-title"
			className={cn(
				"grid overflow-hidden rounded-2xl bg-card md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]",
				className
			)}
		>
			<GlobeMap
				center={center}
				className="aspect-square md:aspect-auto md:min-h-[420px]"
				label="Globe of Titan's server locations"
				onPinSelect={toggle}
				pins={placePins(places)}
				selectedPin={picked}
			/>
			<div className="flex min-w-0 flex-col gap-3 p-4 md:p-5">
				<div>
					<p className={EYEBROW}>Where Titan plays</p>
					<h2
						className="mt-1 font-display font-extrabold text-2xl uppercase leading-tight"
						id="server-globe-title"
					>
						{players > 0
							? `${players} playing in ${countLabel(places.filter((p) => p.players > 0).length, "place")}`
							: `${countLabel(places.length, "place")}, all quiet`}
					</h2>
				</div>
				<ul className="flex flex-col gap-1">
					{places.map((p) => {
						const on = p.code === picked;
						return (
							<li key={p.code}>
								<button
									aria-pressed={on}
									className={cn(
										"flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring",
										on && "bg-tint-strong hover:bg-tint-strong"
									)}
									onClick={() => toggle(p.code)}
									type="button"
								>
									<span
										aria-hidden="true"
										className={cn(
											"size-2.5 shrink-0 rounded-full",
											p.players > 0 ? "bg-[#3ea6ff]" : "bg-muted-foreground/40"
										)}
									/>
									<span className="min-w-0 flex-1">
										<span className="block truncate font-semibold text-sm">
											{p.location.label}
										</span>
										<span className="block text-muted-foreground text-xs">
											{countLabel(p.servers, "server")}
											{p.players > 0 ? `, ${p.players} playing` : ""}
										</span>
									</span>
									<PingBars ping={p.ping} />
									{p.ping.state === "ok" ? (
										<span className="w-12 text-right font-semibold text-sm tabular-nums">
											{p.ping.ms}
											<span className="font-normal text-muted-foreground">
												{" "}
												ms
											</span>
										</span>
									) : (
										<span className="w-12" />
									)}
								</button>
							</li>
						);
					})}
				</ul>
				{picked ? (
					<button
						className="self-start rounded-lg px-2 py-1 font-semibold text-muted-foreground text-xs hover:bg-tint hover:text-foreground"
						onClick={() => onPick(null)}
						type="button"
					>
						Show every place
					</button>
				) : null}
			</div>
		</section>
	);
}
