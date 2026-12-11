"use client";

// Follow or unfollow a player, and the "Follows you" badge that goes with it.
// Following each other makes friends (Titan Farm friend watering).
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { UserCheckIcon, UserPlusIcon } from "lucide-react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import type { FollowLink } from "./follow-queries";
import {
	useFollowLink,
	useSetFollow,
	useViewerSteamId,
} from "./follow-queries";

/** Before the first answer: nobody follows anybody. */
const NO_LINK: FollowLink = { followedBy: false, following: false };

function followLabel({ followedBy, following }: FollowLink): string {
	if (following) {
		return followedBy ? "Friends" : "Following";
	}
	return followedBy ? "Follow back" : "Follow";
}

/**
 * Nothing on your own row. Signed out it is hidden, or with `prompt` a
 * "Sign in to follow" link (the profile header). `seed` is the state a list
 * row already has.
 */
export function FollowButton({
	steamId,
	seed,
	prompt = false,
	className,
}: {
	steamId: string;
	seed?: FollowLink;
	prompt?: boolean;
	className?: string;
}) {
	const viewer = useViewerSteamId();
	const link = useFollowLink(steamId, seed);
	const setFollow = useSetFollow(steamId);
	if (!viewer) {
		return prompt ? (
			<SteamSignInButton
				className={className}
				label="Sign in to follow"
				size="sm"
			/>
		) : null;
	}
	// A failed first answer hides the button; a failed refresh keeps the last one.
	if (viewer === steamId || (link.isError && !link.data)) {
		return null;
	}
	const state: FollowLink = link.data ?? NO_LINK;
	const label = followLabel(state);
	return (
		<Button
			aria-label={state.following ? `${label}. Unfollow` : label}
			aria-pressed={state.following}
			className={cn(
				"min-w-24",
				state.following &&
					"hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive",
				className
			)}
			// Held until the first answer, so the header does not jump.
			disabled={!link.data || setFollow.isPending}
			onClick={() => setFollow.mutate(!state.following)}
			size="sm"
			title={
				state.following
					? undefined
					: "Follow each other to water each other's Titan Farm crops"
			}
			variant={state.following ? "outline" : "default"}
		>
			{state.following ? (
				<>
					<UserCheckIcon className="group-hover/button:hidden" />
					<span className="group-hover/button:hidden">{label}</span>
					<span className="hidden group-hover/button:inline">Unfollow</span>
				</>
			) : (
				<>
					<UserPlusIcon />
					{label}
				</>
			)}
		</Button>
	);
}

/** "Follows you", shown when this player follows the signed-in viewer. */
export function FollowsYouBadge({
	steamId,
	seed,
	className,
}: {
	steamId: string;
	seed?: FollowLink;
	className?: string;
}) {
	const link = useFollowLink(steamId, seed);
	if (!link.data?.followedBy) {
		return null;
	}
	return (
		<Badge
			className={cn("h-4 shrink-0 px-1.5 text-[10px] font-normal", className)}
			variant="secondary"
		>
			Follows you
		</Badge>
	);
}
