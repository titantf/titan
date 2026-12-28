"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n, useT } from "@/i18n/provider";
import {
	type NavigationWatcher,
	watchNavigation,
} from "@/lib/navigation-watch";

/**
 * Shows from the tap on that the next page is loading (#4584): the line in the
 * phone bar and the pressed look of what was tapped are drawn from <html>
 * (lib/navigation-watch.ts), and screen readers hear it once when it takes
 * longer. Next.js reads out the new page's title when it is there.
 */
export function NavigationWatch() {
	const t = useT();
	const { lang } = useI18n();
	// Set in the transition of the page change, so it is drawn with its page.
	const [arrived, setArrived] = useState(0);
	const [loading, setLoading] = useState(false);
	const watcher = useRef<NavigationWatcher | null>(null);

	useEffect(() => {
		const watching = watchNavigation({
			announce: setLoading,
			started: setArrived,
		});
		watcher.current = watching;
		return () => {
			watching.stop();
		};
	}, []);
	useEffect(() => {
		watcher.current?.arrived(arrived);
	}, [arrived]);

	return (
		<p className="sr-only" data-nav-status="" lang={lang} role="status">
			{loading ? t("Loading the page") : null}
		</p>
	);
}
