import { Button } from "@hype/ui/components/button";
import { UserRoundIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

/**
 * Opens a player's public titan.tf profile, in this tab like every own link
 * (#1203). On every staff page about one person; nothing without a SteamID.
 */
export function ViewProfileButton({ steamId }: { steamId?: string | null }) {
	return steamId ? (
		<Button
			nativeButton={false}
			render={<Link href={`/u/${steamId}` as Route} />}
			variant="outline"
		>
			<UserRoundIcon />
			View profile
		</Button>
	) : null;
}
