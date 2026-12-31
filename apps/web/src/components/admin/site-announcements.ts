"use client";

/*
 * Which announcements a slot shows and which ones the viewer closed. The
 * cards and the carousel that draw them are in site-alert-deck.tsx.
 */
import type {
	SiteAlert,
	SiteAlertKey,
	SiteAlerts,
} from "@hype/contracts/admin";
import { useSyncExternalStore } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import {
	RENOWN_PROMO_COPY,
	RENOWN_PROMO_STORAGE_KEY,
	renownPromoVersion,
	showRenownPromo,
} from "./renown-promo";
import { useSiteAlertsQuery } from "./site-alerts-query";

/**
 * What the rail and the corner pill page through: the staff alerts, then the
 * Renown cross-promotion (renown-promo.ts) when staff turned it on. At most
 * one promotion card, never a strip on top of the page.
 */
export type Announcement =
	{ kind: "alert"; alert: SiteAlert } | { kind: "renown" };
type DismissKey = SiteAlertKey | "renown";

/** The slots: every page shows the site-wide alert, `/` also its own. */
export const HOME_KEYS: readonly SiteAlertKey[] = ["global", "home"];
export const GLOBAL_KEYS: readonly SiteAlertKey[] = ["global"];

const RENOWN: Announcement = { kind: "renown" };
const RENOWN_VERSION = renownPromoVersion();

export const announcementKey = (item: Announcement): DismissKey =>
	item.kind === "alert" ? item.alert.key : "renown";
export const announcementTitle = (item: Announcement): string =>
	item.kind === "alert" ? item.alert.title : RENOWN_PROMO_COPY.title;

const KEYS: readonly DismissKey[] = ["global", "home", "renown"];
const storageKey = (key: DismissKey) =>
	key === "renown" ? RENOWN_PROMO_STORAGE_KEY : `hype.alert.dismissed.${key}`;

/*
 * Dismissals, shared by every slot on the page: the version of each alert
 * (and of the promotion's copy) the viewer closed, in localStorage (and in
 * memory when storage is unavailable, so a dismissal still lasts for this
 * page view).
 */
const memory: Partial<Record<DismissKey, string>> = {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function stored(key: DismissKey): string {
	try {
		return window.localStorage.getItem(storageKey(key)) ?? "";
	} catch {
		return "";
	}
}

/** One line per key, in KEYS order: a string, so the snapshot is stable. */
const readDismissed = () =>
	KEYS.map((key) => memory[key] ?? stored(key)).join("\n");
const NONE_DISMISSED = KEYS.map(() => "").join("\n");
const noneDismissed = () => NONE_DISMISSED;

export function dismissAnnouncement(item: Announcement) {
	const key = announcementKey(item);
	const version = item.kind === "alert" ? item.alert.version : RENOWN_VERSION;
	memory[key] = version;
	try {
		window.localStorage.setItem(storageKey(key), version);
	} catch {
		// storage unavailable: dismissed for this page view only
	}
	for (const listener of listeners) {
		listener();
	}
}

/**
 * The active alerts of `which` the viewer has not closed, in that order, then
 * the Renown card when it is on and not closed. Dismissal is remembered per
 * alert version (editing an alert shows it again) and per promotion copy.
 * Until the caller has hydrated only `initial` counts: the right column
 * hydrates after the shell has the alerts, which its HTML does not (#1424).
 */
export function useSiteAlerts(
	which: readonly SiteAlertKey[],
	initial?: SiteAlerts | null
): Announcement[] {
	const query = useSiteAlertsQuery(initial);
	const data = useHydrated() ? query.data : initial;
	const dismissed = useSyncExternalStore(
		subscribe,
		readDismissed,
		noneDismissed
	).split("\n");
	const items: Announcement[] = [];
	for (const key of which) {
		const alert = data?.[key];
		if (alert?.active && dismissed[KEYS.indexOf(key)] !== alert.version) {
			items.push({ alert, kind: "alert" });
		}
	}
	if (
		showRenownPromo(
			data?.promos,
			dismissed[KEYS.indexOf("renown")] ?? "",
			RENOWN_VERSION
		)
	) {
		items.push(RENOWN);
	}
	return items;
}
