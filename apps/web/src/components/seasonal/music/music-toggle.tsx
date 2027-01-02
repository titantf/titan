"use client";

import { useSyncExternalStore } from "react";

import { useSetSiteChoice } from "@/components/site/site-choice-sync";
import { useMusicSetting } from "./music-setting";
import {
	musicHosted,
	pauseMusic,
	playMusic,
	subscribeMusicHost,
} from "./player";
import { useHolidayTune } from "./use-holiday-tune";

/** The switch while the site has a tune to play (the medley or the New Year
    song), else null. Turning it on plays at once: the press itself lets the
    page make sound. Used by the
    settings page (its Customization rows) and the menus' display switches
    (components/site/display-switches.tsx, #1218). */
export function useMusicToggle() {
	const tune = useHolidayTune();
	const [on] = useMusicSetting();
	const setChoice = useSetSiteChoice();
	const hosted = useSyncExternalStore(
		subscribeMusicHost,
		musicHosted,
		() => false
	);
	if (!(tune && hosted)) {
		return null;
	}
	const set = (next: boolean) => {
		setChoice("siteMusic", next);
		if (next) {
			playMusic(tune);
		} else {
			pauseMusic();
		}
	};
	return { on, set, title: on ? "Turn music off" : "Turn music on" };
}
