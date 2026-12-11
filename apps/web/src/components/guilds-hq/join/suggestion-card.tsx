"use client";

import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";

import { GuildEst } from "@/components/guilds/guild-est";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { GuildBanner } from "../banner/guild-banner";
import { TagPlate } from "../parts";
import type { BoardRow } from "../types";

/** One open guild to join now: its banner, level, place and room left. */
export function Suggestion({
	joined,
	onJoin,
	row,
	signedIn,
}: {
	joined: boolean;
	onJoin: (row: BoardRow) => void;
	row: BoardRow;
	signedIn: boolean;
}) {
	const { guild } = row;
	let action = (
		<Button className="w-full" onClick={() => onJoin(row)} size="lg">
			Join {guild.tag}
		</Button>
	);
	if (joined) {
		action = (
			<p className="text-success flex h-9 items-center justify-center gap-1.5 text-sm font-semibold">
				<CheckIcon aria-hidden="true" className="size-4" />
				Joined
			</p>
		);
	} else if (!signedIn) {
		action = (
			<SteamSignInButton className="w-full" label="Sign in to join" size="lg" />
		);
	}
	return (
		<li className="bg-card flex flex-col gap-4 rounded-2xl border p-4">
			<div className="flex items-start gap-4">
				<GuildBanner
					className="-mt-4 w-14 drop-shadow"
					flag={guild}
					size="md"
				/>
				<div className="min-w-0 flex-1">
					<h3 className="font-display truncate text-xl leading-none font-extrabold uppercase">
						{guild.name}
					</h3>
					<p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
						<TagPlate tag={guild.tag} />
						<span className="font-medium">Level {row.level}</span>
						<GuildEst
							className="text-muted-foreground text-xs"
							createdAt={row.createdAt}
						/>
					</p>
					<dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
						<div>
							<dt className="text-muted-foreground">This week</dt>
							<dd className="font-display text-xl leading-tight font-extrabold">
								#{row.position}
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">Members</dt>
							<dd className="font-display text-xl leading-tight font-extrabold tabular-nums">
								{row.memberCount}
								<span className="text-muted-foreground font-sans text-xs font-normal">
									{" "}
									/ {row.seats}
								</span>
							</dd>
						</div>
					</dl>
				</div>
			</div>
			{action}
		</li>
	);
}
