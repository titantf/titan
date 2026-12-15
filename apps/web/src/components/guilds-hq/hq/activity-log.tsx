import { ArrowUpCircleIcon, PinIcon, SwordsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { LevelNum, Num } from "@/components/core/num";

import { MedalDisc, Panel, PlayerFace } from "../parts";
import type { ActivityEntry } from "../types";
import { ago, MEDAL_NAMES } from "../words";

const ICON = "size-6 shrink-0 rounded-full bg-tint-strong p-1";

function entryParts(entry: ActivityEntry): {
	icon: ReactNode;
	text: ReactNode;
} {
	switch (entry.kind) {
		case "added":
			return {
				icon: <PlayerFace player={entry.player} />,
				text: (
					<>
						<b className="font-semibold">{entry.player.name}</b> added{" "}
						<Num value={entry.amount} /> {entry.unit} to {entry.contract}
					</>
				),
			};
		case "medal":
			return {
				icon: <MedalDisc className="size-6" medal={entry.medal} />,
				text: (
					<>
						<b className="font-semibold">{MEDAL_NAMES[entry.medal]} reached</b>{" "}
						on {entry.contract}
					</>
				),
			};
		case "joined":
			return {
				icon: <PlayerFace player={entry.player} />,
				text: (
					<>
						<b className="font-semibold">{entry.player.name}</b> joined the
						guild
					</>
				),
			};
		case "picked":
		case "pinned":
			return {
				icon: <PinIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<b className="font-semibold">{entry.player.name}</b>{" "}
						{entry.kind === "picked" ? "picked" : "pinned"} {entry.contract}
					</>
				),
			};
		case "level":
			return {
				icon: <ArrowUpCircleIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<b className="font-semibold">
							Level <LevelNum value={entry.level} />
						</b>
						: {entry.unlock} unlocked
					</>
				),
			};
		default:
			return {
				icon: <SwordsIcon aria-hidden="true" className={ICON} />,
				text: entry.ahead ? (
					<>
						The guild <b className="font-semibold">took the lead</b> over [
						{entry.rival}]
					</>
				) : (
					<>
						[{entry.rival}] <b className="font-semibold">took the lead</b>
					</>
				),
			};
	}
}

/** The short log of what the guild did lately, newest first. */
export function ActivityLog({
	activity,
	className,
	now,
	wide = false,
}: {
	activity: ActivityEntry[];
	className?: string;
	now: string;
	/** Across the page: the entries run in columns. */
	wide?: boolean;
}) {
	return (
		<Panel className={className} id="activity" title="Activity">
			{activity.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					Nothing has happened yet.
				</p>
			) : (
				<ol
					className={
						wide ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3" : "space-y-3"
					}
				>
					{activity.map((entry) => {
						const { icon, text } = entryParts(entry);
						return (
							<li className="flex items-start gap-2.5 text-sm" key={entry.id}>
								{icon}
								<p className="min-w-0 flex-1 leading-snug">
									{text}
									<time
										className="block text-muted-foreground text-xs"
										dateTime={entry.at}
									>
										{ago(entry.at, now)}
									</time>
								</p>
							</li>
						);
					})}
				</ol>
			)}
		</Panel>
	);
}
