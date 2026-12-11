import type { SantaBand as Band } from "@hype/contracts/secret-santa";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { apiGetOrNull } from "@/lib/api";

import { countdownText, countdownTo } from "./format";

/** The band never breaks the home page: any failure shows nothing. */
async function loadBand(): Promise<Band | null> {
	try {
		const res = await apiGetOrNull<{ band: Band | null }>(
			"/api/secret-santa/band"
		);
		return res?.band ?? null;
	} catch {
		return null;
	}
}

/**
 * One line on the home page while an event is running ("Secret Santa:
 * sign-ups close in 3 d"), linking to /secret-santa. The same height as the
 * "playing now" line, so the home page does not grow taller.
 */
export async function SantaBand() {
	const band = await loadBand();
	if (!band) {
		return null;
	}
	const left = band.at ? countdownText(countdownTo(band.at, Date.now())) : null;
	return (
		<Link
			className="bg-tint hover:bg-tint-strong focus-visible:ring-ring mx-4 mb-2 flex items-center gap-3 rounded-2xl px-4 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
			href={"/secret-santa" as Route}
		>
			<svg
				aria-hidden="true"
				className="text-brand-text size-6 shrink-0"
				viewBox="0 0 24 24"
			>
				<path
					d="M3 10 H21 V21 H3 Z M2 6 H22 V10 H2 Z M12 6 V21 M12 6 C9 1 5 3 8 6 M12 6 C15 1 19 3 16 6"
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth="1.8"
				/>
			</svg>
			<span className="min-w-0 flex-1 truncate">
				<span className="font-bold">{band.text}</span>
				{left ? (
					<span className="text-muted-foreground tabular-nums"> in {left}</span>
				) : null}
			</span>
			<ArrowRightIcon
				aria-hidden="true"
				className="text-muted-foreground size-4"
			/>
		</Link>
	);
}
