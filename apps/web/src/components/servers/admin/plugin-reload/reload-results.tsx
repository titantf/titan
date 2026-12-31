"use client";

import { Button } from "@hype/ui/components/button";
import { useQueries } from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { ServerPlaceName } from "../server-place-name";
import {
	allAnswered,
	heldServers,
	mergeSent,
	type ReloadLine,
	type ReloadSend,
	reloadIds,
	serverResult,
} from "./reload-model";
import { reloadStatusQuery } from "./reload-queries";

function AnswerLine({ line }: { line: ReloadLine }) {
	return (
		<li>
			<p className="wrap-anywhere font-mono text-muted-foreground text-xs">
				{line.command}
			</p>
			{line.answer ? (
				<pre className="wrap-anywhere mt-1 whitespace-pre-wrap rounded-md bg-tint px-2 py-1.5 font-mono text-xs">
					{line.answer.trim()}
				</pre>
			) : null}
			{line.answer === "" ? (
				<p className="text-xs">Done. The server printed nothing.</p>
			) : null}
		</li>
	);
}

/**
 * What each server answered to a reload; fills in while they answer. A server
 * with an MvM run got nothing: `onReloadHeld` sends it there after a yes, and
 * its answers join the others. Each send is asked about from its own time on.
 */
export function ReloadResults({
	busy,
	onReloadHeld,
	sends,
}: {
	busy: boolean;
	onReloadHeld: (serverIds: string[]) => void;
	sends: readonly ReloadSend[];
}) {
	const answers = useQueries({
		queries: sends
			.map(({ sent, sentAt }) => ({ ids: reloadIds(sent), sentAt }))
			.filter(({ ids }) => ids.length > 0)
			.map(({ ids, sentAt }) => reloadStatusQuery(ids, sentAt)),
	});
	const items = answers.flatMap(({ data }) => data?.items ?? []);
	const open = answers.filter(({ data }) => !allAnswered(data?.items));
	const failed = answers.find(({ error }) => error);
	const merged = mergeSent(sends);
	const held = heldServers(merged);
	return (
		<div className="space-y-3">
			<div aria-live="polite" role="status">
				<ul className="space-y-4">
					{merged.servers.map((server) => {
						const { lines, pill } = serverResult(
							server.commandIds,
							merged.commands,
							items,
							server.held
						);
						return (
							<li className="space-y-2" key={server.id}>
								<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
									<ServerPlaceName
										className="min-w-0 flex-1 basis-52 text-sm"
										place={server}
									/>
									<StatusPill dot tone={pill.tone}>
										{pill.label}
									</StatusPill>
								</div>
								{lines.length > 0 ? (
									<ul className="space-y-2">
										{lines.map((line) => (
											<AnswerLine key={line.id} line={line} />
										))}
									</ul>
								) : null}
							</li>
						);
					})}
				</ul>
			</div>
			{held.length > 0 ? (
				<div className="space-y-2">
					<p className="text-sm">
						Players are in an MvM run on {countLabel(held.length, "server")}.
						Restarting a plugin there can end what the run has: modifiers and
						perks go off, and the mission no longer counts.
					</p>
					<ConfirmButton
						busy={busy}
						confirmLabel="Reload and end the run"
						description="The players there lose their run."
						onConfirm={() => onReloadHeld(held)}
						title={`Reload on ${countLabel(held.length, "server")} during a run?`}
					>
						Reload there anyway
					</ConfirmButton>
				</div>
			) : null}
			{failed ? (
				<p className="text-destructive text-sm" role="alert">
					{errorMessage(failed.error, "Could not read the answers")}
				</p>
			) : null}
			{open.length > 0 ? (
				<Button
					onClick={() => {
						for (const { refetch } of open) {
							refetch();
						}
					}}
					size="sm"
					variant="outline"
				>
					<RotateCwIcon data-icon="inline-start" />
					Check again
				</Button>
			) : null}
		</div>
	);
}
