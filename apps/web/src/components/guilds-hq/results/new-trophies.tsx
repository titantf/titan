"use client";

import { useState } from "react";

import { TrophyButton, TrophyViewer } from "../hq/trophy-viewer";
import type { GuildFlag, Trophy } from "../types";

/** What the week put on the shelf, standing on a plank under the place. */
export function NewTrophies({
	flag,
	own,
	trophies,
}: {
	flag: GuildFlag;
	/** The viewer is in this guild: it is their shelf. */
	own: boolean;
	trophies: Trophy[];
}) {
	const [open, setOpen] = useState<string | null>(null);
	if (trophies.length === 0) {
		return null;
	}
	const shelf = own ? "your shelf" : "the shelf";
	return (
		<>
			<ul
				aria-label={`New on ${shelf}`}
				className="mx-auto mt-6 flex max-w-md justify-center border-foreground/20 border-b-[5px]"
			>
				{trophies.map((trophy) => (
					<li className="flex max-w-28 flex-1 justify-center" key={trophy.id}>
						<TrophyButton
							className="-mb-0.5 h-[84px] w-[72px]"
							flag={flag}
							onOpen={setOpen}
							trophy={trophy}
						/>
					</li>
				))}
			</ul>
			<p className="mt-2 text-muted-foreground text-xs">
				{trophies.length} new on {shelf}
			</p>
			<TrophyViewer
				flag={flag}
				onSelect={setOpen}
				open={open}
				trophies={trophies}
			/>
		</>
	);
}
