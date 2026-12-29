import { Button } from "@hype/ui/components/button";
import { PopoverTitle } from "@hype/ui/components/popover";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "cn";
import {
	CheckIcon,
	type LucideIcon,
	MapIcon,
	MoonIcon,
	PlayIcon,
	ServerIcon,
	SparklesIcon,
	SquareIcon,
	UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { STOP_IDLE_FIRST, type usePlay } from "../lib/game-run";
import { AUTO, autoNote, type IdleRow, idleRows } from "../lib/idle-mode";
import { useIdleMode } from "../lib/use-idle-mode";
import { Dot } from "./page";

type Play = ReturnType<typeof usePlay>;

function MenuRow({
	current = false,
	disabled = false,
	icon: Icon,
	label,
	note,
	onClick,
}: {
	/** Its page is the open one. */
	current?: boolean;
	disabled?: boolean;
	icon: LucideIcon;
	label: string;
	note: string;
	onClick: () => void;
}) {
	return (
		<button
			aria-current={current ? "page" : undefined}
			className={cn(
				"flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
				current ? "bg-brand/15" : "enabled:hover:bg-muted/60"
			)}
			disabled={disabled}
			onClick={onClick}
			type="button"
		>
			<span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted">
				<Icon aria-hidden="true" className="size-4" />
			</span>
			<span className="min-w-0">
				<span className="block font-semibold">{label}</span>
				<span className="block truncate text-muted-foreground text-xs">
					{note}
				</span>
			</span>
		</button>
	);
}

/** What the Play row says under its name. */
function playNote(play: Play): string {
	const { idle, launching, running, status, updating } = play;
	if (idle) {
		return STOP_IDLE_FIRST;
	}
	if (running) {
		return "TF2 is running";
	}
	if (updating.length > 0) {
		return "Skips the update";
	}
	return launching ? "Starting TF2…" : status;
}

/**
 * One choice: its name and a line under it, like the menu's rows above. The
 * whole row is the radio button, which has no look of its own: the picked row
 * is tinted and its icon turns into a check.
 */
function ChoiceRow({
	checked,
	children,
	disabled = false,
	icon: Icon,
	id,
	name,
	onPick,
}: {
	checked: boolean;
	/** The line under the name. */
	children: ReactNode;
	disabled?: boolean;
	icon: LucideIcon;
	id: string;
	name: string;
	onPick: () => void;
}) {
	return (
		<label className="group relative flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/60 has-checked:bg-brand/15 has-disabled:opacity-50">
			<input
				checked={checked}
				className="absolute inset-0 cursor-pointer appearance-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
				disabled={disabled}
				name="idle-server"
				onChange={onPick}
				type="radio"
				value={id}
			/>
			<span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition-colors group-has-checked:bg-brand group-has-checked:text-brand-foreground">
				{checked ? (
					<CheckIcon aria-hidden="true" className="size-4" strokeWidth={3} />
				) : (
					<Icon aria-hidden="true" className="size-4" />
				)}
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate font-semibold text-[13px]">{name}</span>
				<span className="flex items-center gap-3 text-muted-foreground text-xs">
					{children}
				</span>
			</span>
		</label>
	);
}

/** A server's map and how full it is. */
function ServerFacts({
	full,
	map,
	players,
}: Pick<IdleRow, "full" | "map" | "players">) {
	return (
		<>
			{map ? (
				<span className="flex min-w-0 items-center gap-1">
					<MapIcon aria-hidden="true" className="size-3 shrink-0" />
					<span className="truncate">{map}</span>
				</span>
			) : null}
			{players ? (
				<span className="flex shrink-0 items-center gap-1 tabular-nums">
					<UsersIcon aria-hidden="true" className="size-3" />
					<span className="sr-only">Players</span> {players}
				</span>
			) : null}
			{full ? <span className="shrink-0">{full}</span> : null}
		</>
	);
}

/** Auto (#1691) and the servers Idle mode can join, as one choice. */
function ServerChoice({
	disabled,
	idle,
}: {
	disabled: boolean;
	idle: ReturnType<typeof useIdleMode>;
}) {
	if (idle.loading) {
		return (
			<div className="mt-2 space-y-0.5">
				<Skeleton className="h-12 rounded-xl" />
				<Skeleton className="h-12 rounded-xl" />
			</div>
		);
	}
	if (idle.joinable.length === 0) {
		return null;
	}
	return (
		<fieldset className="-mx-2 mt-2 min-w-0" disabled={disabled}>
			<legend className="sr-only">Server for Idle mode</legend>
			<div className="relative max-h-52 space-y-0.5 overflow-y-auto">
				<ChoiceRow
					checked={idle.pick === AUTO}
					disabled={!idle.signedIn}
					icon={SparklesIcon}
					id={AUTO}
					name="Auto"
					onPick={() => idle.choose(AUTO)}
				>
					{autoNote(idle.signedIn)}
				</ChoiceRow>
				{idleRows(idle.joinable, idle.open, idle.plus).map((row) => (
					<ChoiceRow
						checked={idle.pick === row.id}
						disabled={row.full !== null}
						icon={ServerIcon}
						id={row.id}
						key={row.id}
						name={row.name}
						onPick={() => idle.choose(row.id)}
					>
						<ServerFacts full={row.full} map={row.map} players={row.players} />
					</ChoiceRow>
				))}
			</div>
		</fieldset>
	);
}

/** Idle mode (#1211) in the menu: pick a server and Start, or where it runs and Stop. */
function IdleSection({ onDone, play }: { onDone: () => void; play: Play }) {
	const idle = useIdleMode(play);
	const { on, retry } = idle;
	const starts = !on || retry;
	const stopLabel = play.stopping ? "Stopping…" : "Stop Idle mode";
	const readyLabel = retry ? "Try again" : "Start Idle mode";
	const startLabel = idle.busy ? "Starting…" : readyLabel;
	return (
		<section
			aria-labelledby="play-menu-idle"
			className="shrink-0 px-4 pt-2 pb-4"
		>
			<h3 className="flex items-center gap-2 font-semibold" id="play-menu-idle">
				<MoonIcon aria-hidden="true" className="size-4" />
				Idle mode
			</h3>
			<p className="mt-1 text-muted-foreground text-xs">
				Keeps you on a server in the background, without sound, while you do
				other things. You count as AFK.
			</p>
			{on ? (
				<p className="mt-2.5 flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 font-medium text-[13px]">
					<Dot tone={idle.tone} />
					<span className="min-w-0 truncate">{idle.where}</span>
				</p>
			) : null}
			{idle.autoLines.map((line) => (
				<p className="mt-2 text-muted-foreground text-xs" key={line}>
					{line}
				</p>
			))}
			{idle.note ? (
				<p className="mt-2 text-muted-foreground text-xs">{idle.note}</p>
			) : null}
			{starts ? (
				<ServerChoice
					disabled={idle.busy || (play.running && !idle.open)}
					idle={idle}
				/>
			) : null}
			{starts ? (
				<Button
					className="mt-3 w-full rounded-full"
					disabled={!idle.canStart}
					onClick={() => idle.start(onDone)}
				>
					<PlayIcon data-icon="inline-start" />
					{startLabel}
				</Button>
			) : null}
			{idle.canStop ? (
				<Button
					className={cn("w-full rounded-full", starts ? "mt-2" : "mt-3")}
					disabled={play.stopping}
					onClick={() => {
						play.stop();
						onDone();
					}}
					variant={starts ? "outline" : "default"}
				>
					<SquareIcon className="fill-current" data-icon="inline-start" />
					{stopLabel}
				</Button>
			) : null}
		</section>
	);
}

/** What the sidebar's PLAY opens (#1505): Play, Servers and Idle mode. */
export function PlayMenu({
	onDone,
	onServers,
	play,
	serversOpen,
}: {
	/** Closes the menu. */
	onDone: () => void;
	onServers: () => void;
	/** The button's own, so it shows a start pressed here. */
	play: Play;
	serversOpen: boolean;
}) {
	const waits = play.updating.length > 0 && !play.running;
	return (
		<>
			<PopoverTitle className="sr-only">Play menu</PopoverTitle>
			<div className="shrink-0 space-y-0.5 p-1.5">
				<MenuRow
					disabled={play.running || play.launching || play.idle !== null}
					icon={PlayIcon}
					label={waits ? "Play now" : "Play"}
					note={playNote(play)}
					onClick={() => {
						play.launch();
						onDone();
					}}
				/>
				<MenuRow
					current={serversOpen}
					icon={ServerIcon}
					label="Servers"
					note="Servers with your ping, and parties"
					onClick={() => {
						onServers();
						onDone();
					}}
				/>
			</div>
			<IdleSection onDone={onDone} play={play} />
		</>
	);
}
