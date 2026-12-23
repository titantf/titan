import { Button } from "@hype/ui/components/button";
import { PopoverTitle } from "@hype/ui/components/popover";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "cn";
import {
	type LucideIcon,
	MoonIcon,
	PlayIcon,
	ServerIcon,
	SquareIcon,
} from "lucide-react";

import type { usePlay } from "../lib/game-run";
import { idleOptions } from "../lib/idle-mode";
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
function playNote({ idle, launching, running, status }: Play): string {
	if (idle) {
		return "Stop Idle mode first";
	}
	if (running) {
		return "TF2 is running";
	}
	return launching ? "Starting TF2…" : status;
}

/** The servers Idle mode can join, as one choice. */
function ServerChoice({
	disabled,
	idle,
}: {
	disabled: boolean;
	idle: ReturnType<typeof useIdleMode>;
}) {
	if (idle.loading) {
		return (
			<div className="mt-2.5 space-y-1.5">
				<Skeleton className="h-10 rounded-xl" />
				<Skeleton className="h-10 rounded-xl" />
			</div>
		);
	}
	if (idle.joinable.length === 0) {
		return null;
	}
	return (
		<fieldset className="mt-2.5 min-w-0" disabled={disabled}>
			<legend className="sr-only">Server for Idle mode</legend>
			<div className="relative max-h-40 space-y-0.5 overflow-y-auto rounded-xl bg-muted/50 p-1">
				{idleOptions(idle.joinable).map((option) => (
					<label
						className="relative flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted has-disabled:cursor-default has-checked:bg-brand/15 has-disabled:opacity-50 has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset"
						key={option.value}
					>
						<input
							checked={idle.pick?.serverId === option.value}
							className="size-4 shrink-0 accent-brand outline-none"
							name="idle-server"
							onChange={() => idle.choose(option.value)}
							type="radio"
							value={option.value}
						/>
						<span className="min-w-0">
							<span className="block truncate font-medium text-[13px]">
								{option.label}
							</span>
							{option.note ? (
								<span className="block truncate text-muted-foreground text-xs">
									{option.note}
								</span>
							) : null}
						</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}

/** Idle mode (#1211) in the menu: pick a server and Start, or where it runs and Stop. */
function IdleSection({ onDone, play }: { onDone: () => void; play: Play }) {
	const idle = useIdleMode(play);
	const on = play.idle === "running";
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
				Keeps you on a server without picture or sound, light on your PC. You
				count as AFK, and Steam drops no items.
			</p>
			{on ? (
				<p className="mt-2.5 flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 font-medium text-[13px]">
					<Dot tone="ok" />
					<span className="min-w-0 truncate">
						{idle.runningOn ? `Running on ${idle.runningOn}` : "Running"}
					</span>
				</p>
			) : (
				<ServerChoice disabled={idle.busy || play.running} idle={idle} />
			)}
			{idle.note ? (
				<p className="mt-2 text-muted-foreground text-xs">{idle.note}</p>
			) : null}
			{on ? null : (
				<Button
					className="mt-3 w-full rounded-full"
					disabled={!idle.canStart}
					onClick={() => idle.start(onDone)}
				>
					<PlayIcon data-icon="inline-start" />
					{idle.busy ? "Starting…" : "Start Idle mode"}
				</Button>
			)}
			{on && play.canStop ? (
				<Button
					className="mt-3 w-full rounded-full"
					disabled={play.stopping}
					onClick={() => {
						play.stop();
						onDone();
					}}
				>
					<SquareIcon className="fill-current" data-icon="inline-start" />
					{play.stopping ? "Stopping…" : "Stop Idle mode"}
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
	return (
		<>
			<PopoverTitle className="sr-only">Play menu</PopoverTitle>
			<div className="shrink-0 space-y-0.5 p-1.5">
				<MenuRow
					disabled={play.running || play.launching || play.idle !== null}
					icon={PlayIcon}
					label="Play"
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
					note="Every Titan server, with your ping"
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
