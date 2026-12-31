"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";

import { useServerNow } from "@/hooks/use-server-now";

import type { ServerView } from "../types";
import { Booster } from "./boost-badge";
import {
	BOOST_RULE,
	BOOST_SERVER_PARAM,
	BOOSTS_HREF,
	boostXpText,
} from "./boosts-model";

/** Who boosts this server and its extra XP, on the server page (#429). */
export function ServerBoostPanel({ server }: { server: ServerView }) {
	const now = useServerNow(30_000);
	const { boost } = server;
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-sm">Boosts</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
				<div className="min-w-0 space-y-2">
					{boost ? (
						<ul className="flex flex-wrap gap-x-4 gap-y-1">
							{boost.players.map((player) => (
								<li className="min-w-0" key={player.steamId}>
									<Booster player={player} />
								</li>
							))}
						</ul>
					) : null}
					<p className="text-muted-foreground text-sm" suppressHydrationWarning>
						{boost
							? boostXpText(boost.xpEndsAt, now)
							: `Nobody boosts this server now. ${BOOST_RULE}`}
					</p>
				</div>
				<Button
					className="pointer-coarse:min-h-11 max-sm:w-full"
					nativeButton={false}
					render={
						<Link
							href={
								`${BOOSTS_HREF}?${BOOST_SERVER_PARAM}=${server.serverId}` as Route
							}
						/>
					}
					size="sm"
					variant="secondary"
				>
					Boost this server
				</Button>
			</CardContent>
		</Card>
	);
}
