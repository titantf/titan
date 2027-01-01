"use client";

import "./new-year.css";

import { useCallback, useEffect, useRef, useState } from "react";

import { useUsable } from "@/hooks/use-usable";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import {
	claimMidnight,
	type Midnight,
	midnightNow,
	NEW_YEAR_AUTO,
	type NewYearPreview,
	newYearLook,
	parseNewYearPreview,
	previewMidnight,
	type ShownStorage,
	untilNextMidnight,
} from "@/lib/new-year";
import {
	NEW_YEAR_QUERY,
	readNewYearPreview,
	writeNewYearPreview,
} from "@/lib/new-year-gate";

import { NewYearConfetti } from "./new-year-confetti";
import { NewYearShow } from "./new-year-show";

/** The clock is read this often: laptops sleep, and the look has an end. */
const RECHECK_MS = 60_000;

/**
 * The preview this tab is in, or null. A `?new-year=` in the address starts
 * one, which lasts for the tab, or ends it (`auto`).
 */
function startPreview(): NewYearPreview | null {
	const raw = new URLSearchParams(window.location.search).get(NEW_YEAR_QUERY);
	const asked = parseNewYearPreview(raw);
	if (asked === NEW_YEAR_AUTO) {
		writeNewYearPreview(null);
		return null;
	}
	if (asked) {
		writeNewYearPreview(raw);
		return asked;
	}
	const kept = parseNewYearPreview(readNewYearPreview());
	return kept === NEW_YEAR_AUTO ? null : kept;
}

function shownStorage(): ShownStorage | null {
	try {
		return window.localStorage;
	} catch {
		return null; // blocked: this tab still remembers what it showed
	}
}

/**
 * The New Year on the site: the look of 31 December and 1 January with light
 * confetti falling all day, and fireworks at each midnight on Earth and at the visitor's own. A preview shows
 * the look and plays its midnight once on every page load. The seasonal layer
 * loads this chunk only then (lib/new-year-gate.ts), and not at all with
 * reduced motion or the quiet look.
 */
export function NewYear() {
	const zone = useViewerZone();
	// As the snow: measuring a page that still loads is one more layout of it.
	const usable = useUsable();
	const [preview] = useState(startPreview);
	const [realLook, setRealLook] = useState<number | null>(null);
	const [show, setShow] = useState<Midnight | null>(() =>
		preview ? previewMidnight(preview, zone) : null
	);
	const lastShown = useRef(0);
	const onDone = useCallback(() => setShow(null), []);

	useEffect(() => {
		if (preview) {
			return;
		}
		let timer = 0;
		const check = () => {
			window.clearTimeout(timer);
			if (document.hidden) {
				return; // read again when the visitor comes back
			}
			const now = Date.now();
			setRealLook(newYearLook(now, zone));
			const midnight = midnightNow(now, zone);
			if (midnight && midnight.at > lastShown.current) {
				lastShown.current = midnight.at;
				if (claimMidnight(shownStorage(), midnight.at)) {
					setShow(midnight);
				}
			}
			const next = untilNextMidnight(now, zone) ?? RECHECK_MS;
			timer = window.setTimeout(check, Math.min(next, RECHECK_MS));
		};
		check();
		document.addEventListener("visibilitychange", check);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", check);
		};
	}, [preview, zone]);

	const look = preview?.year ?? realLook;
	useEffect(() => {
		if (look === null) {
			return;
		}
		const root = document.documentElement;
		root.setAttribute("data-new-year", String(look));
		return () => root.removeAttribute("data-new-year");
	}, [look]);

	return (
		<>
			{look === null ? null : (
				<div
					aria-hidden="true"
					className="new-year-glow"
					data-season-decor=""
				/>
			)}
			{look !== null && usable ? <NewYearConfetti /> : null}
			{show ? (
				<NewYearShow key={show.at} midnight={show} onDone={onDone} />
			) : null}
		</>
	);
}
