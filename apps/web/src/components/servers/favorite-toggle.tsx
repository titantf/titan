"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon, StarIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";

import { steamSignInUrl } from "@/lib/steam-sign-in";

import { type FavoriteSeed, starLabel } from "./favorites-model";
import { useSetFavorite } from "./use-favorites";

/** 44 px to a finger on a phone, 32 px beside a mouse; the same box in every state. */
const STAR =
	"inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-tint-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-on:text-warning data-on:hover:text-warning md:size-8";

/**
 * The star on a server in the list and on the Play card: add it to the
 * account's favourites or take it off, at once (the account saves it in
 * the background; a failure puts the star back and says why). Signed out,
 * the same star is the Steam sign-in link and comes back to this page.
 * When the list reorders under it (favourites go first), the focus stays on
 * the star the player pressed.
 */
export function FavoriteStar({
	serverId,
	seed,
	on,
	signedIn,
	className,
}: {
	serverId: string;
	seed: FavoriteSeed;
	on: boolean;
	signedIn: boolean;
	className?: string;
}) {
	const pathname = usePathname();
	const set = useSetFavorite(serverId, seed);
	const ref = useRef<HTMLButtonElement>(null);
	const refocus = useRef<boolean>(false);
	// The cached list changes at once too; this also covers a list not loaded yet.
	const shown = set.isPending && set.variables ? set.variables.favorited : on;
	// Moving a row in the DOM drops its focus: give it back, unless the
	// player has gone on to something else.
	useEffect(() => {
		if (!refocus.current) {
			return;
		}
		const button = ref.current;
		const lost =
			document.activeElement === null ||
			document.activeElement === document.body;
		if (button && lost) {
			button.focus({ preventScroll: true });
		}
		if (!set.isPending) {
			refocus.current = false;
		}
	});
	const label = starLabel(shown, signedIn);
	const icon = (
		<StarIcon
			aria-hidden="true"
			className={cn("size-[18px]", shown && "fill-current")}
		/>
	);
	if (!signedIn) {
		return (
			<a
				aria-label={label}
				className={cn(STAR, className)}
				href={steamSignInUrl(pathname || "/servers")}
				title={label}
			>
				{icon}
			</a>
		);
	}
	return (
		<button
			aria-label={label}
			className={cn(STAR, className)}
			data-on={shown ? "" : undefined}
			onClick={() => {
				// One change at a time: the second press of a double click waits.
				if (set.isPending) {
					return;
				}
				refocus.current = document.activeElement === ref.current;
				set.mutate({ favorited: !shown });
			}}
			ref={ref}
			title={label}
			type="button"
		>
			{icon}
		</button>
	);
}

/**
 * The heart: favourite a server or stop. A favourite shows in "Jump back in"
 * and, unless switched off, sends a notification when it starts filling.
 * `size` "icon" sits on a cover card; "sm" names itself (the server view).
 */
export function FavoriteButton({
	serverId,
	name,
	favorite,
	size = "icon",
	className,
}: {
	serverId: string;
	name: string;
	favorite: FavoriteServerDto | null;
	size?: "icon" | "sm";
	className?: string;
}) {
	const set = useSetFavorite(serverId);
	const on = favorite !== null;
	// The state the player asked for shows at once; a failure puts it back.
	const shown = set.isPending ? (set.variables?.favorited ?? on) : on;
	return (
		<Button
			aria-label={size === "icon" ? `Favourite ${name}` : undefined}
			aria-pressed={shown}
			className={cn("favorite-button", className)}
			data-on={shown ? "" : undefined}
			disabled={set.isPending}
			onClick={() => set.mutate({ favorited: !shown })}
			size={size === "icon" ? "icon-sm" : "sm"}
			variant="outline"
		>
			<HeartIcon aria-hidden="true" />
			{size === "sm" ? "Favourite" : null}
		</Button>
	);
}

/**
 * "Tell me when it starts filling": the seeding alert of a favourite. On a
 * server that is not a favourite yet, switching it on favourites it too.
 */
export function SeedingAlertSwitch({
	serverId,
	favorite,
}: {
	serverId: string;
	favorite: FavoriteServerDto | null;
}) {
	const set = useSetFavorite(serverId);
	const id = useId();
	const on = favorite?.seedingAlerts ?? false;
	const shown = set.isPending ? (set.variables?.seedingAlerts ?? on) : on;
	return (
		<div className="flex items-start gap-3">
			<Switch
				aria-describedby={`${id}-note`}
				checked={shown}
				disabled={set.isPending}
				id={id}
				onCheckedChange={(checked) =>
					set.mutate(
						checked
							? { favorited: true, seedingAlerts: true }
							: { favorited: favorite !== null, seedingAlerts: false }
					)
				}
			/>
			<div className="min-w-0 space-y-0.5">
				<label className="font-medium text-sm" htmlFor={id}>
					Tell me when it starts filling
				</label>
				<p className="text-muted-foreground text-xs" id={`${id}-note`}>
					{favorite
						? "You get a notification on the site when people start joining."
						: "Saves it as a favourite and sends you a notification when people start joining."}
				</p>
			</div>
		</div>
	);
}
