"use client";

import type { HostChange } from "@hype/contracts/staff-server-hosts";
import {
	AUTO_STOP_CHOICES,
	isTestSetupBusy,
	type TestServer,
} from "@hype/contracts/staff-test-servers";
import { Button } from "@hype/ui/components/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { useMutation } from "@tanstack/react-query";
import {
	MoonIcon,
	PackageCheckIcon,
	RotateCcwIcon,
	SunIcon,
	Trash2Icon,
} from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { TEST_SERVERS_API, useRefreshTestServers } from "./test-server-queries";

const NEVER = "never";

type Change =
	| { kind: "autoStop"; minutes: number | null }
	| { kind: "delete" | "reset" | "setup" | "sleep" | "wake" };

const DONE: Record<Change["kind"], string> = {
	autoStop: "Auto-stop saved",
	delete: "Deleting it",
	reset: "Reset started. It is ready again in about 20 minutes.",
	setup: "Setup started",
	sleep: "Going to sleep",
	wake: "Waking it. This takes a few minutes.",
};

function send(id: string, change: Change): Promise<unknown> {
	const path = `${TEST_SERVERS_API}/${id}`;
	switch (change.kind) {
		case "autoStop":
			return api.patch(path, { autoStopMinutes: change.minutes });
		case "delete":
			return api.delete<HostChange>(path);
		case "sleep":
		case "wake":
			return api.post<HostChange>(`${path}/power`, { action: change.kind });
		default:
			return api.post(`${path}/${change.kind}`);
	}
}

const minutesText = (minutes: number): string => {
	const hours = minutes / 60;
	if (!Number.isInteger(hours)) {
		return `${minutes} minutes`;
	}
	return hours === 1 ? "1 hour" : `${hours} hours`;
};

function AutoStop({
	busy,
	minutes,
	name,
	onChange,
}: {
	busy: boolean;
	minutes: number | null;
	name: string;
	onChange: (minutes: number | null) => void;
}) {
	// A time set in Alchemy itself is shown too.
	const times = [
		...new Set<number>([
			...AUTO_STOP_CHOICES,
			...(minutes === null ? [] : [minutes]),
		]),
	].sort((a, b) => a - b);
	const items = [
		...times.map((time) => ({
			label: `Stops when empty for ${minutesText(time)}`,
			value: String(time),
		})),
		{ label: "Never stops by itself", value: NEVER },
	];
	return (
		<Select
			disabled={busy}
			items={items}
			onValueChange={(value) =>
				onChange(value === NEVER ? null : Number(value))
			}
			value={minutes === null ? NEVER : String(minutes)}
		>
			<SelectTrigger
				aria-label={`Auto-stop of ${name}`}
				className="max-w-full"
				size="sm"
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{items.map((item) => (
					<SelectItem key={item.value} value={item.value}>
						{item.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** What can be done with one test server. */
export function TestServerActions({ server }: { server: TestServer }) {
	const refresh = useRefreshTestServers();
	const change = useMutation({
		mutationFn: (next: Change) => send(server.id, next),
		onError: (error) =>
			toast.error(errorMessage(error, "The server did not make the change")),
		onSettled: () => refresh(),
		onSuccess: (_done, next) => {
			toast.success(DONE[next.kind]);
		},
	});
	const busy = change.isPending;
	const { name, setup, status } = server;
	const asleep = status === "hibernated";
	const on = status === "active";
	const settingUp = setup !== null && isTestSetupBusy(setup.state);
	return (
		<div className="flex flex-wrap items-center gap-2">
			<AutoStop
				busy={busy}
				minutes={server.autoStopMinutes}
				name={name}
				onChange={(minutes) => change.mutate({ kind: "autoStop", minutes })}
			/>
			{asleep ? (
				<Button
					busy={busy}
					onClick={() => change.mutate({ kind: "wake" })}
					size="sm"
					variant="outline"
				>
					<SunIcon data-icon="inline-start" />
					Wake
				</Button>
			) : (
				<Button
					busy={busy}
					disabled={!on || settingUp}
					onClick={() => change.mutate({ kind: "sleep" })}
					size="sm"
					variant="outline"
				>
					<MoonIcon data-icon="inline-start" />
					Sleep
				</Button>
			)}
			<ConfirmButton
				busy={busy}
				confirmLabel="Set up"
				description="SourceMod and the newest Titan plugins go on it, and the game restarts. Titan plugins you changed go back to the released ones. Other files stay."
				disabled={settingUp}
				onConfirm={() => change.mutate({ kind: "setup" })}
				title={`Set up ${name} again?`}
			>
				<PackageCheckIcon />
				Set up again
			</ConfirmButton>
			<ConfirmButton
				busy={busy}
				confirmLabel="Wipe and set up"
				description="Every file on it is deleted, also plugins you uploaded. TF2 and the Titan plugins are then installed again."
				destructive
				disabled={!on || settingUp}
				onConfirm={() => change.mutate({ kind: "reset" })}
				title={`Reset ${name}?`}
			>
				<RotateCcwIcon />
				Reset
			</ConfirmButton>
			<ConfirmButton
				busy={busy}
				confirmLabel="Delete"
				description="The server and every file on it are gone for good."
				destructive
				label={`Delete ${name}`}
				onConfirm={() => change.mutate({ kind: "delete" })}
				size="icon-sm"
				title={`Delete ${name}?`}
				variant="ghost"
			>
				<Trash2Icon />
			</ConfirmButton>
		</div>
	);
}
