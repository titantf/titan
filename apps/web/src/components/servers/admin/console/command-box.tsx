"use client";

import {
	CONSOLE_COMMAND_MAX,
	CONSOLE_JOBS,
	type ConsoleAccess,
	type ConsoleServer,
	consoleCommandProblem,
	consoleCommandWarning,
	isConsoleJob,
} from "@hype/contracts/server-console";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { SendIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";

import { CommandInput } from "../rcon/command-input";
import { useRconConfirm } from "../rcon/use-rcon-confirm";
import { useSendCommand } from "./console-queries";

const COMMAND_ID = "console-command";

const runsHere = (name: string) => consoleCommandProblem(name) === null;
const isJobName = (name: string) =>
	isConsoleJob(name) || CONSOLE_JOBS.some((job) => job.start.trim() === name);

/** What the line under the box says, and whether the line may be sent. */
function adviceOn(command: string, commands: ConsoleAccess["commands"]) {
	const line = command.trim();
	const problem = line ? consoleCommandProblem(line) : null;
	if (problem) {
		return { note: problem, ok: false, warn: true };
	}
	const job = CONSOLE_JOBS.find(({ start }) => command.startsWith(start));
	if (line && commands === "jobs" && !isConsoleJob(line)) {
		return {
			note: job?.hint ?? "You can send the common jobs above, and status.",
			ok: false,
			warn: !job,
		};
	}
	return {
		note:
			job && line === job.start.trim()
				? job.hint
				: "Every command goes in the staff log with your name. The answer shows in the feed.",
		ok: line !== "",
		warn: false,
	};
}

/** Sends a command to one of the servers in the feed. */
export function CommandBox({
	commands,
	servers,
}: {
	commands: ConsoleAccess["commands"];
	servers: readonly ConsoleServer[];
}) {
	const [picked, setPicked] = useState("");
	const [command, setCommand] = useState("");
	const [fills, setFills] = useState(0);
	const focusNext = useRef<boolean>(false);
	const target = servers.find((server) => server.id === picked) ?? servers[0];
	const send = useSendCommand(() => setCommand(""));
	const { ask, dialog } = useRconConfirm((line) =>
		send.mutate({
			command: line,
			// The dialog asked before it ran a line that has a warning.
			confirmed: consoleCommandWarning(line) !== null,
			serverId: target?.id ?? "",
		})
	);
	// After a job button the caret goes to the end of what it put in the box.
	useEffect(() => {
		if (focusNext.current) {
			focusNext.current = false;
			const box = document.getElementById(COMMAND_ID);
			if (box instanceof HTMLInputElement) {
				box.focus();
				box.setSelectionRange(box.value.length, box.value.length);
			}
		}
	});
	if (!target) {
		return null;
	}
	const advice = adviceOn(command, commands);
	return (
		<Panel aria-label="Send a command" className="space-y-3">
			<PanelTitle
				actions={CONSOLE_JOBS.map((job) => (
					<Button
						key={job.start}
						onClick={() => {
							focusNext.current = true;
							setCommand(job.start);
							setFills((n) => n + 1);
						}}
						size="sm"
						variant="outline"
					>
						{job.label}
					</Button>
				))}
				title="Send a command"
			/>
			<form
				className="space-y-1.5"
				onSubmit={(e) => {
					e.preventDefault();
					if (advice.ok && !send.isPending) {
						ask(command.trim());
					}
				}}
			>
				{servers.length > 1 ? (
					<OptionSelect
						aria-label="Server that gets the command"
						className="mb-2 sm:max-w-sm"
						onValueChange={setPicked}
						options={servers.map((server) => ({
							label: server.name,
							value: server.id,
						}))}
						value={target.id}
					/>
				) : null}
				<label className="sr-only" htmlFor={COMMAND_ID}>
					Console command
				</label>
				<div className="flex gap-2">
					<CommandInput
						accepts={commands === "jobs" ? isJobName : runsHere}
						className="font-mono"
						id={COMMAND_ID}
						// A job button starts the box fresh, with its suggestions open.
						key={fills}
						maxLength={CONSOLE_COMMAND_MAX}
						onValueChange={setCommand}
						placeholder="status"
						serverId={target.id}
						value={command}
					/>
					<Button busy={send.isPending} disabled={!advice.ok} type="submit">
						{send.isPending ? (
							<Spinner />
						) : (
							<SendIcon data-icon="inline-start" />
						)}
						Send
					</Button>
				</div>
				{target.online ? null : (
					<p className="text-sm text-warning" role="status">
						{target.name} is offline. A command you send now waits, and runs
						when the server is back, up to 30 days later.
					</p>
				)}
				<p
					className={
						advice.warn
							? "text-sm text-warning"
							: "text-muted-foreground text-sm"
					}
				>
					{advice.note}
				</p>
				{dialog}
			</form>
		</Panel>
	);
}
