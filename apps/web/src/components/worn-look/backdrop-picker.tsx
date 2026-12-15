"use client";

import { qualityColor } from "@hype/contracts/items";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { BACKDROP_HOURS, BACKDROPS, backdropById } from "./backdrops";
import { WornAvatar } from "./worn-avatar";

interface Choice {
	animated: boolean;
	blurb: string;
	id: string | null;
	name: string;
	quality: string | null;
}

/** No item: the team wall everyone has. */
const TEAM_WALL: Choice = {
	animated: false,
	blurb: "The studio wall in your team's colour. Everyone has it.",
	id: null,
	name: "Team colours",
	quality: null,
};

const CHOICES: Choice[] = [TEAM_WALL, ...BACKDROPS];

/**
 * The backdrop picker (Settings and the Loadout's Cosmetics): the player's own saved
 * look on every backdrop, a large try-on with the two places other players
 * see it, and one button to wear it. `owned` and `worn` come from the Flair
 * loadout; `onWear` saves the choice (null takes the backdrop off).
 */
export function BackdropPicker({
	name,
	onWear,
	owned,
	savedAt,
	still,
	team = "red",
	worn,
}: {
	name: string;
	onWear?: (id: string | null) => void;
	owned: readonly string[];
	/** When the look in `still` was saved (the player's last game). */
	savedAt?: string;
	still: string;
	team?: "red" | "blu";
	worn: string | null;
}) {
	const [wearing, setWearing] = useState(backdropById(worn)?.id ?? null);
	const [picked, setPicked] = useState(wearing);
	const choice = CHOICES.find((c) => c.id === picked) ?? TEAM_WALL;
	const has = (id: string | null) => id === null || owned.includes(id);
	const wear = (id: string | null) => {
		setWearing(id);
		onWear?.(id);
	};

	return (
		<div className="grid gap-6 md:grid-cols-[17rem_1fr] md:gap-8">
			<div className="space-y-4">
				<div className="flex items-center gap-4 md:block md:space-y-4">
					<WornAvatar
						backdrop={choice.id}
						className="size-28 md:size-44"
						context="profile"
						name={name}
						size={0}
						still={still}
						team={team}
					/>
					<div className="min-w-0 space-y-1.5">
						<p className="font-bold font-display text-xl leading-tight">
							{choice.name}
						</p>
						{choice.quality ? (
							<p className="flex items-center gap-1.5 font-semibold text-xs">
								<span
									aria-hidden="true"
									className="size-2 rounded-full"
									style={{ background: qualityColor(choice.quality) }}
								/>
								{choice.quality}
								{choice.animated ? (
									<span className="font-medium text-muted-foreground">
										Moves
									</span>
								) : null}
							</p>
						) : (
							<p className="font-semibold text-muted-foreground text-xs">
								Free
							</p>
						)}
						<p className="text-muted-foreground text-sm">{choice.blurb}</p>
					</div>
				</div>

				<PickerAction
					choice={choice}
					has={has(choice.id)}
					onWear={wear}
					wearing={wearing === choice.id}
				/>

				<div className="space-y-2 rounded-xl bg-muted/60 p-3">
					<p className="font-medium text-muted-foreground text-xs">
						How others see you
					</p>
					<div
						className="flex items-center gap-2.5 text-sm"
						data-flair-context="list"
					>
						<span className="w-4 text-center font-semibold text-muted-foreground tabular-nums">
							1
						</span>
						<WornAvatar
							backdrop={choice.id}
							size={32}
							still={still}
							team={team}
						/>
						<span className="min-w-0 flex-1 truncate font-semibold">
							{name}
						</span>
						<span className="font-semibold tabular-nums">12,480</span>
					</div>
					<div className="flex items-start gap-2 text-sm">
						<WornAvatar
							backdrop={choice.id}
							size={24}
							still={still}
							team={team}
						/>
						<p className="min-w-0">
							<span className="font-semibold">{name}</span>{" "}
							<span className="text-muted-foreground">gg, one more?</span>
						</p>
					</div>
				</div>

				{savedAt ? (
					<p className="text-muted-foreground text-xs">
						Your look was saved <RelativeTime date={savedAt} withTitle />, from
						your last game. A backdrop changes at once. The look itself updates
						the next time you spawn on a titan server.
					</p>
				) : null}
			</div>

			<ul className="grid grid-cols-3 content-start gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-5">
				{CHOICES.map((c) => (
					<li key={c.id ?? "team"}>
						<button
							aria-label={`${c.name}${wearing === c.id ? ", wearing" : ""}${has(c.id) ? "" : `, ${BACKDROP_HOURS} hours of play`}`}
							aria-pressed={picked === c.id}
							className="group/tile block w-full rounded-2xl text-left focus-visible:outline-none"
							onClick={() => setPicked(c.id)}
							type="button"
						>
							<span
								className={cn(
									"relative block rounded-[20%] p-1 transition-shadow",
									"group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-ring",
									picked === c.id
										? "ring-2 ring-foreground"
										: "ring-1 ring-border group-hover/tile:ring-foreground/40"
								)}
							>
								<WornAvatar
									backdrop={c.id}
									className="block aspect-square w-full"
									shape="tile"
									size={0}
									still={still}
									team={team}
								/>
								{wearing === c.id ? (
									<span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-foreground text-background">
										<CheckIcon aria-hidden="true" className="size-3.5" />
									</span>
								) : null}
								{has(c.id) ? null : (
									<span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 font-semibold text-[11px] text-white">
										<LockIcon aria-hidden="true" className="size-3" />
										{BACKDROP_HOURS} h
									</span>
								)}
							</span>
							<span className="mt-1.5 flex items-center gap-1.5 px-1">
								{c.quality ? (
									<span
										aria-hidden="true"
										className="size-2 shrink-0 rounded-full"
										style={{ background: qualityColor(c.quality) }}
									/>
								) : null}
								<span className="truncate font-medium text-[13px]">
									{c.name}
								</span>
							</span>
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

function PickerAction({
	choice,
	has,
	onWear,
	wearing,
}: {
	choice: Choice;
	has: boolean;
	onWear: (id: string | null) => void;
	wearing: boolean;
}) {
	if (wearing) {
		return (
			<div className="flex items-center gap-2">
				<Button className="flex-1" disabled size="lg">
					<CheckIcon aria-hidden="true" />
					Wearing
				</Button>
				{choice.id ? (
					<Button onClick={() => onWear(null)} size="lg" variant="outline">
						Take off
					</Button>
				) : null}
			</div>
		);
	}
	if (has) {
		return (
			<Button className="w-full" onClick={() => onWear(choice.id)} size="lg">
				Wear
			</Button>
		);
	}
	return (
		<div className="space-y-1.5">
			<Button
				className="w-full"
				nativeButton={false}
				render={<Link href="/loadout?tab=cosmetics" />}
				size="lg"
			>
				Get it in Cosmetics
			</Button>
			<p className="text-center text-muted-foreground text-xs">
				{BACKDROP_HOURS} hours of play
			</p>
		</div>
	);
}
