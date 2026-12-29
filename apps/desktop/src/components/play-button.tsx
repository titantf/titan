import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { cn } from "cn";
import { ChevronUpIcon, SquareIcon, ZapIcon } from "lucide-react";
import { useState } from "react";

import { idleWaits, stopTip, usePlay } from "../lib/game-run";
import { idleDoubt } from "../lib/idle-mode";
import { updateTip, useUpdateLine } from "../lib/play-update";
import { useIdleServerName } from "../lib/use-idle-mode";
import { Dot } from "./page";
import { PlayMenu } from "./play-menu";

const GAME = "Team Fortress 2";

/** The two lines on the button, and its tooltip. `update`: the pack updated before TF2 starts. */
function words(
	play: ReturnType<typeof usePlay>,
	server: string | null,
	update: string
) {
	const { idle, kept, running, status, stopping } = play;
	const closing = kept ? "Stopping" : "Closing";
	const idleTitle = stopping ? closing : "Idle mode";
	if (idle === "starting") {
		return {
			line: "Starting…",
			tip: "Idle mode is starting",
			title: "Idle mode",
		};
	}
	const doubt = idleDoubt(idle, play.canStop);
	if (doubt) {
		return {
			line: doubt.label,
			tip: doubt.note,
			title: idleTitle,
		};
	}
	if (idle === "joining") {
		return {
			line: server ?? "Joining…",
			tip: server ? `Idle mode joins ${server}` : "Idle mode joins a server",
			title: idleTitle,
		};
	}
	if (idle) {
		return {
			line: server ?? "Running",
			tip: server ? `Idle mode runs on ${server}` : "Idle mode runs",
			title: idleTitle,
		};
	}
	if (update && !running) {
		return { line: update, tip: updateTip(play.updating), title: "Updating" };
	}
	const now = stopping ? "Closing" : "Playing";
	return { line: GAME, tip: status, title: running ? now : "Play" };
}

/**
 * Closes TF2, beside the words; in the rail a square under the lightning. In
 * Idle mode it is its square alone, so the server's name has room.
 */
function StopButton({
	play,
	rail,
}: {
	play: ReturnType<typeof usePlay>;
	rail: boolean;
}) {
	const square = rail || play.idle !== null;
	return (
		<button
			className={cn(
				"ln-stop flex shrink-0 items-center justify-center rounded-full",
				square
					? "size-9"
					: "h-9 @max-[14.5rem]:w-9 gap-1.5 @max-[14.5rem]:px-0 px-3 font-semibold text-[13px]",
				!rail && "@max-[14.5rem]:mr-3 mr-4"
			)}
			data-hold-tip=""
			data-tip-side={rail ? "right" : undefined}
			disabled={play.stopping}
			onClick={play.stop}
			title={stopTip(play)}
			type="button"
		>
			<SquareIcon aria-hidden="true" className="size-3 fill-current" />
			{/* At the narrow end Stop is its square alone, so PLAYING still fits. */}
			<span className={square ? "sr-only" : "@max-[14.5rem]:sr-only"}>
				Stop
			</span>
		</button>
	);
}

/** The dot's colour on the lightning. */
const DOT = {
	joining: "bg-warning",
	late: "bg-warning",
	left: "bg-warning",
	none: "bg-brand",
	noServer: "bg-warning",
	notJoined: "bg-warning",
	running: "bg-success",
	starting: "bg-warning",
	unknown: "bg-warning",
} as const;

/** The lightning, with a dot on it while TF2 runs. */
function Lightning({
	play,
	quiet,
	rail,
}: {
	play: ReturnType<typeof usePlay>;
	quiet: boolean;
	rail: boolean;
}) {
	return (
		<span
			className={cn(
				"relative flex shrink-0 items-center justify-center rounded-full",
				rail ? "size-8" : "@max-[14.5rem]:size-8 size-9",
				!quiet && "bg-brand-foreground text-brand"
			)}
		>
			<ZapIcon
				aria-hidden="true"
				className={cn("fill-current", quiet ? "size-5" : "size-4")}
			/>
			{quiet ? (
				<span
					aria-hidden="true"
					className={cn(
						"absolute top-0 right-0 size-2.5 rounded-full",
						DOT[play.idle ?? "none"],
						!play.stopping && "motion-safe:animate-pulse"
					)}
				/>
			) : null}
		</span>
	);
}

/** The wide button's two lines, and its arrow while no Stop takes the room. */
function Words({
	arrow,
	idle,
	line,
	quiet,
	title,
}: {
	arrow: boolean;
	idle: ReturnType<typeof usePlay>["idle"];
	line: string;
	quiet: boolean;
	title: string;
}) {
	return (
		<>
			<span className="min-w-0 flex-1">
				<span className="block whitespace-nowrap font-display font-extrabold @max-[14.5rem]:text-base text-lg uppercase leading-none tracking-tight">
					{title}
				</span>
				<span
					className={cn(
						"mt-1 flex items-center gap-1.5 text-[12px]",
						quiet ? "text-muted-foreground" : "opacity-80"
					)}
				>
					{idle ? <Dot tone={idle === "running" ? "ok" : "warn"} /> : null}
					<span className="truncate">{line}</span>
				</span>
			</span>
			{arrow ? (
				<ChevronUpIcon
					aria-hidden="true"
					className="@max-[14.5rem]:hidden size-4 shrink-0 opacity-70"
				/>
			) : null}
		</>
	);
}

/**
 * The sidebar's one big button (#1505), the lightning titan.tf has on its own
 * Play button. It opens a menu with Play, Servers and Idle mode
 * (play-menu.tsx). While TF2 runs it reads PLAYING, or IDLE MODE with the
 * server, with Stop beside it; while packs are updated before TF2 starts,
 * UPDATING with the pack (#1442). The tooltip says which TF2 this is; on touch,
 * a press and hold shows it. In the narrow window's rail (#736) it is a
 * square, with a dot while TF2 runs.
 */
export function PlayButton({
	onServers,
	rail = false,
	serversOpen,
}: {
	onServers: () => void;
	rail?: boolean;
	/** The server list is the open page. */
	serversOpen: boolean;
}) {
	const [open, setOpen] = useState(false);
	const play = usePlay();
	const { idle, launching, running } = play;
	const server = useIdleServerName(play);
	const update = useUpdateLine(play.updating);
	const { line, tip, title } = words(play, server, update);
	// TF2 runs, waits for updates or Idle mode starts: the same block, quiet.
	const quiet = running || idle !== null || update !== "";
	const stoppable = (running && play.canStop) || idleWaits(idle);

	return (
		<div
			className={cn(
				"flex items-center rounded-2xl",
				quiet ? "ln-playing" : "ln-play",
				rail && "mx-auto w-12 flex-col",
				rail && quiet && "pb-2"
			)}
			data-busy={launching || undefined}
		>
			<Popover onOpenChange={setOpen} open={open}>
				<PopoverTrigger
					className={cn(
						"ln-play-open flex items-center rounded-2xl",
						rail
							? "size-12 shrink-0 justify-center"
							: "min-w-0 flex-1 @max-[14.5rem]:gap-2.5 gap-3 @max-[14.5rem]:px-3 px-4 py-3.5 text-left"
					)}
					data-hold-tip=""
					data-tip-side={rail ? "right" : undefined}
					title={tip}
				>
					{rail || !quiet ? (
						<Lightning play={play} quiet={quiet} rail={rail} />
					) : null}
					{rail ? (
						<span className="sr-only">
							{title} {line}
						</span>
					) : (
						<Words
							arrow={!stoppable}
							idle={idle}
							line={line}
							quiet={quiet}
							title={title}
						/>
					)}
				</PopoverTrigger>
				<PopoverContent
					align={rail ? "end" : "start"}
					className="max-h-(--available-height) w-80 max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto rounded-2xl p-0"
					collisionPadding={12}
					side={rail ? "right" : "top"}
					sideOffset={rail ? 14 : 8}
				>
					<PlayMenu
						onDone={() => setOpen(false)}
						onServers={onServers}
						play={play}
						serversOpen={serversOpen}
					/>
				</PopoverContent>
			</Popover>
			{stoppable ? <StopButton play={play} rail={rail} /> : null}
			<span className="sr-only" role="status">
				{quiet ? title : ""}
			</span>
		</div>
	);
}
