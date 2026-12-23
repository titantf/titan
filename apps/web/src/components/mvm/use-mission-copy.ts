"use client";

// Opens the Workshop mission of `?copy=<workshop id>` in the Mission Maker
// (titantf/titan#1531). The address drops the copy once it is open, so a
// reload does not make a second one.
import { useEffect } from "react";

import type { Mission } from "@/lib/mvm/mission";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import {
	COPY_KEY,
	copiedMission,
	copyErrorText,
	copyIdIn,
	getMissionCopy,
	isFinal,
	missionCopyHref,
	needsSignIn,
} from "./mission-copy";

function dropCopyKey() {
	const url = new URL(window.location.href);
	url.searchParams.delete(COPY_KEY);
	window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

function showError(id: string, error: unknown) {
	toast.error(
		copyErrorText(error),
		needsSignIn(error)
			? {
					action: {
						label: "Sign in",
						onClick: () =>
							window.location.assign(steamSignInUrl(missionCopyHref(id))),
					},
				}
			: undefined
	);
}

/** `onCopy` gets the mission once, as a new one; keep it stable. */
export function useMissionCopy(onCopy: (mission: Mission) => void) {
	useEffect(() => {
		const id = copyIdIn(window.location.search);
		let live = true;
		if (id) {
			getMissionCopy(id).then(
				(copy) => {
					if (!live) {
						return;
					}
					dropCopyKey();
					const read = copiedMission(copy);
					if (read.ok) {
						onCopy(read.mission);
						toast.success("Copy opened. Save it to keep it in your account.");
					} else {
						toast.error(`That mission's file can't be read: ${read.error}.`);
					}
				},
				(error: unknown) => {
					if (!live) {
						return;
					}
					if (isFinal(error)) {
						dropCopyKey();
					}
					showError(id, error);
				}
			);
		}
		return () => {
			live = false;
		};
	}, [onCopy]);
}
