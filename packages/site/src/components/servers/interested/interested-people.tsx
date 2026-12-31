"use client";

import type { InterestedState } from "@hype/contracts/interested";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { PlayerLink } from "@/components/social/profile-hover";
import { useServerNow } from "@/hooks/use-server-now";

import {
	emptyPlaces,
	helpLine,
	hiddenHint,
	isEnough,
	needLine,
	unnamedLine,
} from "./interested-model";

/** The minutes left are all that changes by itself. */
const TICK_MS = 20_000;
/** Faces before "+N": in the list, and on phones and other pages. */
const LIST_FACES = 4;
const FEW_FACES = 3;
// Relative, as the faces are: it lies over the one before it.
const CIRCLE =
	"relative flex size-7 shrink-0 items-center justify-center rounded-full ring-2 ring-card";

type Look = "list" | "lobby" | "page";

function More({ className, count }: { className?: string; count: number }) {
	return count > 0 ? (
		<span
			className={cn(
				CIRCLE,
				"bg-secondary font-semibold text-secondary-foreground text-xs tabular-nums",
				className
			)}
		>
			+{count}
		</span>
	) : null;
}

/**
 * The faces, "+N" for the rest and the private ones, and in the list the
 * empty places. Decoration: the button says it in words.
 */
function Faces({ look, state }: { look: Look; state: InterestedState }) {
	const list = look === "list";
	const small = list && "max-md:size-6";
	const shown = state.people.slice(0, list ? LIST_FACES : FEW_FACES);
	const few = Math.min(shown.length, FEW_FACES);
	const places = list ? emptyPlaces(state) : [];
	return (
		<span
			aria-hidden="true"
			className="flex shrink-0 *:not-first:-ml-2"
			title={hiddenHint(state.hidden)}
		>
			{shown.map((player, index) => (
				<PlayerPicture
					className={cn(
						"size-7 ring-2 ring-card",
						small,
						index >= FEW_FACES && "max-md:hidden"
					)}
					key={player.steamId}
					player={player}
				/>
			))}
			<More
				className={cn(small, shown.length > few && "max-md:hidden")}
				count={state.count - shown.length}
			/>
			{shown.length > few ? (
				<More className={cn(small, "md:hidden")} count={state.count - few} />
			) : null}
			{places.map((place) => (
				<span
					className="relative flex size-7 shrink-0 items-center justify-center rounded-full border border-foreground/30 border-dashed bg-card text-muted-foreground max-md:hidden"
					key={place}
				>
					<PlusIcon className="size-3" />
				</span>
			))}
		</span>
	);
}

function WhoDialog({
	onOpenChange,
	open,
	state,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	state: InterestedState;
}) {
	const now = useServerNow(TICK_MS);
	const unnamed = unnamedLine(state);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="max-md:max-h-[50dvh]">
				<DialogHeader>
					<DialogTitle>Who wants to play {state.title}</DialogTitle>
					<DialogDescription>{helpLine(state, now)}</DialogDescription>
				</DialogHeader>
				{state.people.length > 0 ? (
					<ul className="grid grid-cols-1">
						{state.people.map((player) => (
							<li key={player.steamId}>
								<PlayerLink
									className="flex min-h-11 items-center gap-3 rounded-lg px-2 font-medium hover:bg-tint"
									steamId={player.steamId}
								>
									<PlayerPicture player={player} size="sm" />
									<ReadFlairName
										className="min-w-0 truncate"
										steamId={player.steamId}
									>
										{player.name}
									</ReadFlairName>
									<PlayerBadges steamId={player.steamId} />
								</PlayerLink>
							</li>
						))}
					</ul>
				) : null}
				{unnamed ? (
					<p className="text-muted-foreground text-sm">
						{unnamed} Players with a private profile are counted, not named.
					</p>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

/**
 * Who wants to play it and how many are still needed. A press lists them: a
 * dialog on a desktop, a drawer on a phone.
 */
export function InterestedPeople({
	className,
	look = "page",
	state,
}: {
	className?: string;
	look?: Look;
	state: InterestedState;
}) {
	const [open, setOpen] = useState(false);
	const enough = isEnough(state) && state.on !== "playing";
	const box = cn(
		"flex min-h-9 items-center gap-2.5",
		look === "list" &&
			"md:max-xl:flex-col md:max-xl:items-start md:max-xl:gap-1",
		className
	);
	const inside = (
		<>
			<Faces look={look} state={state} />
			<span
				className={cn(
					"text-[13px] tabular-nums",
					look === "lobby" ? "opacity-85" : "text-muted-foreground",
					enough && "font-semibold text-success opacity-100"
				)}
			>
				{needLine(state)}
			</span>
		</>
	);
	if (state.count === 0) {
		return <div className={box}>{inside}</div>;
	}
	return (
		<>
			<button
				className={cn(
					box,
					"relative rounded-lg text-left outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
				)}
				onClick={() => setOpen(true)}
				type="button"
			>
				<span className="sr-only">
					{state.count} of {state.needed} want to play {state.title}.
				</span>
				{inside}
				<span className="sr-only">Show who</span>
			</button>
			{open ? <WhoDialog onOpenChange={setOpen} open state={state} /> : null}
		</>
	);
}
