"use client";

import { useEffect, useRef } from "react";

import { AD_SIZE, type AdNetwork } from "@/lib/ads";

import { fillAd } from "./fill-ad";

/**
 * The labelled box of an ad. Its size is there from the first HTML, so the
 * page does not move when the ad arrives or when none does. A screen too
 * narrow for the ad has no box (300px plus the page's side space).
 */
export function AdBox({ id, network }: { id: string; network: AdNetwork }) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (box.current) {
			fillAd(box.current, network);
		}
	}, [network]);
	return (
		<aside
			aria-label="Advertisement"
			className="mt-10 flex flex-col items-center gap-2 max-[347px]:hidden"
		>
			<span className="rounded-full border px-2 py-0.5 font-medium text-muted-foreground text-xs">
				Advertisement
			</span>
			<div className="overflow-hidden" id={id} ref={box} style={AD_SIZE} />
		</aside>
	);
}
