"use client";

import {
	HOST_COMMAND_MAX,
	hostCommandProblem,
} from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { SendIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { CommandInput } from "../rcon/command-input";
import { useRconConfirm } from "../rcon/use-rcon-confirm";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { hostApi, hostConsoleQuery, useRefreshHost } from "./host-queries";
import { StaleNote } from "./stale-note";

const COMMAND_ID = "host-command";
/** Stopping the server has its own buttons, so it is not suggested here. */
const canSendName = (name: string) => hostCommandProblem(name) === null;

function CommandForm({ id }: { id: string }) {
	const refresh = useRefreshHost(id);
	const [command, setCommand] = useState("");
	const problem = command.trim() ? hostCommandProblem(command) : null;
	const send = useMutation({
		mutationFn: (text: string) =>
			api.post<{ ok: true }>(hostApi(id, "/command"), { command: text }),
		onError: (error) =>
			toast.error(errorMessage(error, "The command was not sent")),
		onSuccess: () => {
			setCommand("");
			refresh("console");
		},
	});
	const { ask, dialog } = useRconConfirm(send.mutate);
	return (
		<form
			className="space-y-1.5"
			onSubmit={(e) => {
				e.preventDefault();
				if (command.trim() && !problem && !send.isPending) {
					ask(command.trim());
				}
			}}
		>
			<label className="sr-only" htmlFor={COMMAND_ID}>
				Console command
			</label>
			<div className="flex gap-2">
				<CommandInput
					accepts={canSendName}
					className="font-mono"
					id={COMMAND_ID}
					maxLength={HOST_COMMAND_MAX}
					onValueChange={setCommand}
					placeholder="sm plugins list"
					serverId={id}
					value={command}
				/>
				<Button
					busy={send.isPending}
					disabled={!command.trim() || problem !== null}
					type="submit"
				>
					{send.isPending ? <Spinner /> : <SendIcon data-icon="inline-start" />}
					Send
				</Button>
			</div>
			<p
				className={
					problem ? "text-sm text-warning" : "text-muted-foreground text-sm"
				}
			>
				{problem ?? "Every command goes in the staff log with your name."}
			</p>
			{dialog}
		</form>
	);
}

/** The last lines of the server's console, and one command at a time. */
export function HostConsole({ id, canSend }: { id: string; canSend: boolean }) {
	const tail = useQuery(hostConsoleQuery(id));
	const end = useRef<HTMLPreElement>(null);
	const lines = tail.data?.lines;
	useEffect(() => {
		if (lines && end.current) {
			end.current.scrollTop = end.current.scrollHeight;
		}
	}, [lines]);
	let body: ReactNode;
	if (lines) {
		body = (
			<pre
				className="max-h-[50dvh] min-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed"
				ref={end}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll box must take focus to scroll with the keyboard.
				tabIndex={0}
			>
				{lines.length > 0 ? lines.join("\n") : "The console is empty."}
			</pre>
		);
	} else if (tail.error) {
		body = (
			<LoadError
				error={tail.error}
				onRetry={() => tail.refetch()}
				title="Could not read the console"
			/>
		);
	} else {
		body = <SkeletonRows className="h-48 rounded-lg" count={1} />;
	}
	return (
		<Panel aria-label="Console" className="space-y-3">
			<PanelTitle hint="Read again every few seconds." title="Console" />
			{lines ? <StaleNote read={tail} /> : null}
			{body}
			{canSend ? <CommandForm id={id} /> : null}
		</Panel>
	);
}
