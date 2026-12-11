"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";
import { useId } from "react";

import { useSetFavorite } from "./use-favorites";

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
				<label className="text-sm font-medium" htmlFor={id}>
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
