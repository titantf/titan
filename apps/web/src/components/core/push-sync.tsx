"use client";

import { useEffect } from "react";

import { useMe } from "@/hooks/use-me";
import { closeReadPush, keepPush } from "@/lib/browser-push";

const ignore = () => undefined;

/**
 * Keeps this browser's notifications in step (#1532): refreshes the
 * subscription (the server drops it with the session it was made in) and
 * closes notifications that were read. Does nothing until the player turned
 * them on in the settings.
 */
export function PushSync() {
	const { data: me } = useMe();
	// undefined: not known yet; null: signed out.
	const userId = me === null ? null : me?.user.id;
	const unread = me?.unreadNotifications;

	useEffect(() => {
		if (userId === undefined) {
			return;
		}
		const keep = () => {
			if (document.visibilityState === "visible") {
				keepPush(userId).catch(ignore);
			}
		};
		keep();
		document.addEventListener("visibilitychange", keep);
		return () => document.removeEventListener("visibilitychange", keep);
	}, [userId]);

	// The live stream refreshes the unread count when something is read.
	useEffect(() => {
		if (!userId) {
			return;
		}
		const close = () => {
			if (document.visibilityState === "visible") {
				closeReadPush(unread === 0).catch(ignore);
			}
		};
		close();
		document.addEventListener("visibilitychange", close);
		return () => document.removeEventListener("visibilitychange", close);
	}, [userId, unread]);

	return null;
}
