import type { MapRating } from "@hype/contracts/maps";
import type { MapCaptureState } from "@hype/contracts/maps-admin";

import { countLabel, percentShares } from "@/lib/format";

export type CaptureTone = "busy" | "danger" | "muted" | "ok" | "warning";

export interface CaptureSummary {
	/** Label of the run button. */
	action: "Capture" | "Capture again";
	/** A run is queued or running: the button waits, the panel polls. */
	busy: boolean;
	facts: { label: string; value: string }[];
	headline: string;
	/** The servers run a newer BSP than the one the shots came from. */
	staleNote: string | null;
	tone: CaptureTone;
}

const HEADLINE: Record<MapCaptureState["status"], [string, CaptureTone]> = {
	done: ["Captured", "ok"],
	failed: ["Last capture failed", "danger"],
	never: ["Never captured", "muted"],
	queued: ["Waiting for the render machine", "busy"],
	running: ["Capturing now", "busy"],
};

function camerasText(capture: MapCaptureState): string {
	if (capture.cameraSource === "fallback") {
		return "None in the map, shot from the spawns and the objective";
	}
	if (capture.cameraSource === "devshot") {
		return countLabel(capture.camerasFound, "devshot camera");
	}
	if (capture.cameraSource === "observer") {
		return countLabel(capture.camerasFound, "spectator camera");
	}
	return "Not known yet";
}

function overviewText(capture: MapCaptureState): string {
	if (capture.overviewSource === "map-file") {
		return "From the map's own overview file";
	}
	if (capture.overviewSource === "rig") {
		return "Made by the rig";
	}
	return "None yet";
}

/** Everything the capture panel says, from the rig's state. */
export function captureSummary(capture: MapCaptureState): CaptureSummary {
	const [headline, tone] = HEADLINE[capture.status];
	const busy = capture.status === "queued" || capture.status === "running";
	const stale =
		capture.bspCrc !== null &&
		capture.currentBspCrc !== null &&
		capture.bspCrc !== capture.currentBspCrc;
	return {
		action: capture.status === "never" ? "Capture" : "Capture again",
		busy,
		facts: [
			{ label: "BSP version", value: capture.bspCrc ?? "Not captured" },
			{ label: "Cameras", value: camerasText(capture) },
			{ label: "Top-down view", value: overviewText(capture) },
		],
		headline,
		staleNote: stale
			? `The servers now run BSP version ${capture.currentBspCrc}. Capture again to shoot it.`
			: null,
		tone: stale && tone === "ok" ? "warning" : tone,
	};
}

export interface RatingRow {
	count: number;
	/** Whole percent of all ratings; the five add up to 100 (or all 0). */
	share: number;
	stars: number;
}

/** The five bars, 5 stars first. */
export function ratingRows(rating: MapRating): RatingRow[] {
	const shares = percentShares(rating.distribution);
	return [5, 4, 3, 2, 1].map((stars) => ({
		count: rating.distribution[stars - 1] ?? 0,
		share: shares[stars - 1] ?? 0,
		stars,
	}));
}

/** "4.3" or "Not rated yet". */
export function ratingAverageText(
	rating: Pick<MapRating, "average" | "count">
): string {
	return rating.count > 0 ? rating.average.toFixed(1) : "Not rated yet";
}
