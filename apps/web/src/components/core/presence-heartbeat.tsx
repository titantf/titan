"use client";

import { useEffect } from "react";

import { useLiveStatus } from "@/hooks/use-live-status";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { claimPresenceBeat, presenceBeatDelay } from "./presence-throttle";

const REF_KEY = "hype.ref";
const REF_CODE_RE = /^\d{1,17}$/u;
/** Legacy `ref` cookie lifetime: 3 hours. */
const REF_TTL_MS = 3 * 60 * 60 * 1000;
const HEARTBEAT_MS = 5 * 60 * 1000;

function readStoredRef(): string | null {
	try {
		const raw = window.localStorage.getItem(REF_KEY);
		if (!raw) {
			return null;
		}
		const parsed = JSON.parse(raw) as { at: number; code: string };
		if (Date.now() - parsed.at > REF_TTL_MS) {
			window.localStorage.removeItem(REF_KEY);
			return null;
		}
		return parsed.code;
	} catch {
		return null;
	}
}

/**
 * Site-wide background tasks for the signed-in user:
 * - web presence heartbeat (legacy active_session.php on every page load),
 *   only while the live stream does not already mark the user present;
 * - referral attribution: `?ref=<code>` is remembered for 3 h and claimed once
 *   the visitor has signed in (new accounts only; the claim records a waiting
 *   referral, the reward comes later, see /referrals).
 */
export function PresenceHeartbeat() {
	const { data: me } = useMe();
	const signedIn = Boolean(me);
	const invalidateMe = useInvalidateMe();
	const firstBeatIn = presenceBeatDelay(signedIn, useLiveStatus());

	useEffect(() => {
		const code = new URLSearchParams(window.location.search).get("ref");
		if (code && REF_CODE_RE.test(code)) {
			try {
				window.localStorage.setItem(
					REF_KEY,
					JSON.stringify({ at: Date.now(), code })
				);
			} catch {
				// storage unavailable — referral simply not remembered
			}
		}
	}, []);

	useEffect(() => {
		if (firstBeatIn === null) {
			return;
		}
		const beat = () => {
			// One beat per minute per browser, however many tabs/reloads.
			let store: Storage | null = null;
			try {
				store = window.localStorage;
			} catch {
				store = null;
			}
			if (!claimPresenceBeat(store)) {
				return;
			}
			api.post("/api/core/presence").catch(() => undefined);
		};
		const first = window.setTimeout(beat, firstBeatIn);
		const timer = window.setInterval(beat, HEARTBEAT_MS);
		return () => {
			window.clearTimeout(first);
			window.clearInterval(timer);
		};
	}, [firstBeatIn]);

	useEffect(() => {
		if (!signedIn) {
			return;
		}
		const code = readStoredRef();
		if (code) {
			api
				.post("/api/core/referrals/claim", { code })
				.then(() => {
					// Nothing is paid at sign-up: both sides are paid once this
					// account has reached the bar shown on /referrals.
					toast.success("Your referral is recorded.", {
						description:
							"You and the player who invited you get gems once you have played. See Referrals for how far along you are.",
					});
					return invalidateMe();
				})
				.catch(() => undefined)
				.finally(() => {
					try {
						window.localStorage.removeItem(REF_KEY);
					} catch {
						// ignore
					}
				});
		}
	}, [signedIn, invalidateMe]);

	return null;
}
