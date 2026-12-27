"use client";

import { OWN_SITE_THEME, siteThemeOfItem } from "@hype/contracts/site-themes";
import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";

import { applyLook, readLook, wearOwnSite } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import { loadSiteThemes } from "@/lib/load-site-themes";

// Every page has LookSync, so what only an account needs loads for members
// alone (the bundle budget, scripts/webperf/bundle-budget.ts). When it cannot
// load, the page keeps the look it has.
const AccountLook = dynamic(
	() =>
		import("./account-look").then(
			(m) => m.AccountLook,
			() => () => null
		),
	{ ssr: false }
);

/**
 * The site theme the viewer wears (#1784) on <html>: put on, taken off, sold
 * or traded away, on this device or another. The page came with it from the
 * server (app/layout.tsx); signed out there is none. The colours of an own
 * design (#1947) are made here when it changed after that.
 */
function useWornSiteTheme() {
	const { data: me } = useMe();
	const worn =
		me === undefined ? undefined : siteThemeOfItem(me?.flair?.siteTheme);
	const own = me?.flair?.siteOwn;
	const served = useRef(own);
	useEffect(() => {
		const current = readLook();
		if (own || worn === undefined || worn === current.siteTheme) {
			return;
		}
		if (worn === null) {
			applyLook({ ...current, siteTheme: null });
			return;
		}
		let gone = false;
		loadSiteThemes()
			.then(() => {
				if (!gone) {
					applyLook({ ...readLook(), siteTheme: worn });
				}
			})
			// The page keeps the look it has; the next one brings the theme.
			.catch(() => undefined);
		return () => {
			gone = true;
		};
	}, [own, worn]);
	useEffect(() => {
		const onPage = own === served.current;
		if (onPage && readLook().siteTheme === OWN_SITE_THEME) {
			return;
		}
		served.current = undefined;
		if (!own) {
			return;
		}
		let gone = false;
		Promise.all([import("@/lib/site-own"), loadSiteThemes()])
			.then(([{ ownSiteStyle }]) => {
				if (!gone) {
					wearOwnSite(ownSiteStyle(own.look));
				}
			})
			// The page keeps the look it has; the next one brings the design.
			.catch(() => undefined);
		return () => {
			gone = true;
		};
	}, [own]);
}

/**
 * Keeps this browser's look in step with the account. It runs when the
 * account's values arrive or change, with the saves still in flight counted
 * in, so a pick made here stays, and goes back when its save is refused.
 */
export function LookSync() {
	const { data: me } = useMe();
	useWornSiteTheme();
	return me ? <AccountLook accountId={me.user.id} /> : null;
}
