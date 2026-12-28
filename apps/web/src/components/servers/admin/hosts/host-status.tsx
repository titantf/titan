"use client";

import {
	formatBytes,
	HOST_KIND_LABELS,
	type HostStatus,
	POWER_ACTIONS,
	POWER_LABELS,
	POWER_STATE_LABELS,
	type PowerAction,
	type PowerState,
} from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import { PlayIcon, PowerIcon, RotateCwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle, StatTile } from "@/components/admin/kit/surface";

import { PowerDialog, type PowerRoute } from "./power-dialog";

const STATE_TONE: Record<PowerState, Tone> = {
	crashed: "bad",
	installing: "wait",
	running: "good",
	starting: "wait",
	stopped: "neutral",
	stopping: "wait",
};

const ICONS: Record<PowerAction, typeof PlayIcon> = {
	kill: PowerIcon,
	restart: RotateCwIcon,
	start: PlayIcon,
	stop: SquareIcon,
};

/** Actions that do nothing in a state. */
const NO_USE: Partial<Record<PowerState, readonly PowerAction[]>> = {
	running: ["start"],
	stopped: ["stop", "kill"],
};

const percent = (part: number, whole: number) =>
	whole > 0 ? `${Math.round((part / whole) * 100)}%` : "";

function uptime(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	if (hours >= 48) {
		return `${Math.floor(hours / 24)} days`;
	}
	if (hours >= 1) {
		return `${hours} h ${Math.floor((seconds % 3600) / 60)} min`;
	}
	return `${Math.floor(seconds / 60)} min`;
}

/**
 * Whether the server's game runs, how busy its machine is, and the power
 * buttons: for staff, and on the panel of a sponsored server (#672), which has
 * its own hint, fewer actions and its own route.
 */
export function HostStatusPanel({
	actions = POWER_ACTIONS,
	canPower,
	hint: ownHint,
	power,
	status,
}: {
	actions?: readonly PowerAction[];
	canPower: boolean;
	hint?: string;
	power?: PowerRoute;
	status: HostStatus;
}) {
	const [action, setAction] = useState<PowerAction | null>(null);
	const { host, playersOnline, state, stats } = status;
	const writes = canPower && host.writes;
	let hint = host.kind ? `Through ${HOST_KIND_LABELS[host.kind]}.` : "";
	if (canPower && !host.writes) {
		hint = `${hint} Read only: changes are switched off for this server.`;
	}
	return (
		<Panel aria-label="Status" className="space-y-4">
			<PanelTitle
				actions={
					writes
						? actions.map((next) => {
								const Icon = ICONS[next];
								return (
									<Button
										disabled={
											state !== null && (NO_USE[state]?.includes(next) ?? false)
										}
										key={next}
										onClick={() => setAction(next)}
										size="sm"
										variant={next === "kill" ? "destructive" : "outline"}
									>
										<Icon data-icon="inline-start" />
										{POWER_LABELS[next]}
									</Button>
								);
							})
						: null
				}
				hint={ownHint ?? hint.trim()}
				title={
					<span className="flex flex-wrap items-center gap-2">
						Status
						<StatusPill dot tone={state ? STATE_TONE[state] : "neutral"}>
							{state ? POWER_STATE_LABELS[state] : "Unknown"}
						</StatusPill>
					</span>
				}
			/>
			<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<StatTile
					label="Players"
					value={playersOnline === null ? "?" : playersOnline}
				/>
				<StatTile
					hint={stats ? `Up ${uptime(stats.uptimeSeconds)}` : undefined}
					label="CPU"
					value={stats ? `${Math.round(stats.cpuPercent)}%` : "?"}
				/>
				<StatTile
					hint={
						stats
							? `${formatBytes(stats.memoryBytes)} of ${formatBytes(stats.memoryLimitBytes)}`
							: undefined
					}
					label="Memory"
					value={
						stats
							? percent(stats.memoryBytes, stats.memoryLimitBytes) ||
								formatBytes(stats.memoryBytes)
							: "?"
					}
				/>
				<StatTile
					hint={
						stats
							? `${formatBytes(stats.diskUsedBytes)} of ${formatBytes(stats.diskTotalBytes)}`
							: undefined
					}
					label="Disk"
					value={
						stats
							? percent(stats.diskUsedBytes, stats.diskTotalBytes) ||
								formatBytes(stats.diskUsedBytes)
							: "?"
					}
				/>
			</div>
			{writes ? (
				<PowerDialog
					action={action}
					id={host.id}
					name={host.name}
					onClose={() => setAction(null)}
					players={playersOnline}
					power={power}
					state={state}
				/>
			) : null}
		</Panel>
	);
}
