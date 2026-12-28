"use client";

import dynamic from "next/dynamic";
import { createContext, use } from "react";
import { ownerAttr } from "@/components/flair/flair-owner";
import { optionalPart } from "@/lib/optional-part";
import { usePlayStreak } from "./play-streaks";

/*
 * The flame and its tiers are a chunk of their own: most avatars on a page
 * have no streak, so a page carries only the list of streaks until one burns.
 */
const ListFlame = dynamic(
	() => optionalPart(import("./flame").then((m) => m.Flame)),
	{
		loading: () => null,
		ssr: false,
	}
);

/** Inside a StreakFire: the avatar in it has its fire already. */
export const InFire = createContext(false);

/**
 * The play streak fire on any avatar of the site, from the shared list of
 * streaks (play-streaks.ts), which holds only streaks of 2 days and up. Put it
 * inside the Avatar root, like the Santa hat: it is drawn behind the picture
 * and nothing moves. A lower flame than StreakFire on the profile, so it
 * stays off the line above. It counts as flair: hidden by the quiet look and
 * by "Show other players' flair". Styles: streak-fire.css (`.avatar-fire`).
 */
export function AvatarFire({
	steamId,
}: {
	steamId: string | null | undefined;
}) {
	const inFire = use(InFire);
	const days = usePlayStreak(inFire ? null : steamId);
	if (days < 2) {
		return null;
	}
	return (
		<span
			className="avatar-fire"
			data-flair-context="list"
			data-flair-owner={ownerAttr(steamId)}
		>
			<span data-flair-art="">
				<ListFlame days={days} inList />
			</span>
		</span>
	);
}
