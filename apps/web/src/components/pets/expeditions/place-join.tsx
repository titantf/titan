"use client";

import { splitMapVersion } from "@hype/contracts/maps-versions";
import {
	type ExpeditionPlace,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import { bareMap } from "@hype/contracts/server-rotation-rules";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { LogInIcon } from "lucide-react";

import { pickJoinServer } from "@/components/map-db/detail/view-model";
import { announceJoin } from "@/components/servers/announce-join";
import type { ServerView } from "@/components/servers/types";
import { useLiveServers } from "@/components/servers/use-live-servers";
import { useInGame } from "@/hooks/use-in-game";

/** Play pays nothing on these servers, so it does not shorten a trip either. */
const NO_PAY_TAG = /^(?:idle|sandbox)$/i;

/** The map whatever its version: a server can run another one than ours. */
const baseOf = (map: string): string => splitMapVersion(bareMap(map)).base;

/** The server to join where this map is on now, or null. */
export function serverOn(
	place: Pick<ExpeditionPlace, "key" | "map">,
	servers: readonly ServerView[]
): ServerView | null {
	const map = baseOf(placeMap(place));
	return pickJoinServer(
		servers.filter(
			({ live, state, tags }) =>
				live &&
				state !== null &&
				baseOf(state.map) === map &&
				!tags.some((tag) => NO_PAY_TAG.test(tag))
		)
	);
}

/** That a Titan server runs this map now, with a way in. Else nothing. */
export function PlaceJoin({
	className,
	place,
}: {
	className?: string;
	place: ExpeditionPlace;
}) {
	const inGame = useInGame();
	const server = serverOn(place, useLiveServers()?.servers ?? []);
	if (!server?.state) {
		return null;
	}
	const { players } = server.state;
	return (
		<div
			className={cn(
				"flex flex-wrap items-center justify-between gap-2 text-xs",
				className
			)}
		>
			<span className="flex items-center gap-1.5 font-medium">
				<span
					aria-hidden="true"
					className="size-2 shrink-0 rounded-full bg-emerald-500"
				/>
				{players > 0 ? `${players} playing it now` : "On a server now"}
			</span>
			{/* The game's own browser cannot open a connect link. */}
			{inGame ? (
				<span>Type !servers in chat to go there.</span>
			) : (
				<Button
					nativeButton={false}
					onClick={announceJoin}
					render={
						<a
							aria-label={`Join ${server.alias}, ${place.name}`}
							href={server.connectUrl}
						/>
					}
					size="sm"
					variant="outline"
				>
					<LogInIcon aria-hidden="true" />
					Join
				</Button>
			)}
		</div>
	);
}
