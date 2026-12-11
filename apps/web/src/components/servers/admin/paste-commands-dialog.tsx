"use client";

import type { StaffBulkAddResult } from "@hype/contracts/staff-maps-commands";
import { parseCommandLines } from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import type { CommandItem } from "../types";
import { bulkAddMessage } from "./bulk-add-message";
import { COMMANDS_KEY, findCommand } from "./commands-model";

const SHOWN_ROWS = 100;
const SHOWN_UNREADABLE = 5;

/**
 * Paste many commands, one `command|alias|description|category` line each.
 * The table under the box shows what will be added before anything is sent.
 */
export function PasteCommandsDialog({
	existing,
	open,
	onOpenChange,
}: {
	existing: readonly CommandItem[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [text, setText] = useState("");
	const parsed = useMemo(() => parseCommandLines(text), [text]);
	const rows = useMemo(
		() =>
			parsed.rows.map((row) => ({
				...row,
				listed: Boolean(findCommand(existing, row.command)),
			})),
		[parsed, existing]
	);
	const fresh = rows.filter((row) => !row.listed).length;
	const listed = rows.length - fresh;
	const form = useFormErrors();
	const add = useMutation({
		mutationFn: () =>
			api.post<StaffBulkAddResult>("/api/servers/admin/commands/bulk", {
				text: parsed.source.join("\n"),
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not add the commands")),
		onSuccess: (result) => {
			toast.success(bulkAddMessage(result, "command", "list"));
			setText("");
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: COMMANDS_KEY });
		},
	});
	const problem = () => {
		if (rows.length === 0) {
			return "Paste at least one line with a command.";
		}
		return fresh === 0
			? "Every command in the paste is already in the list."
			: null;
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<form
					className="min-w-0 space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => add.mutate(),
						() => ({ "commands-bulk": problem() })
					)}
				>
					<DialogHeader>
						<DialogTitle>Paste many commands</DialogTitle>
						<DialogDescription>
							Commands already in the list are skipped, so the same paste can be
							sent again safely.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="commands-bulk">
							One command per line
						</FieldLabel>
						<Textarea
							className="max-h-56 tabular-nums"
							id="commands-bulk"
							onChange={(e) => {
								setText(e.target.value);
								form.clear("commands-bulk");
							}}
							placeholder="!rank|!pos, !level|Show your rank|Profile and stats"
							rows={5}
							spellCheck={false}
							value={text}
							{...form.invalid("commands-bulk")}
						/>
						{form.error("commands-bulk")}
						<FieldDescription>
							Format: command|alias|description|category. Only the command is
							needed; a line with no category goes under Miscellaneous.
						</FieldDescription>
					</Field>
					{text.trim() ? (
						<div aria-live="polite" className="space-y-2 text-sm" role="status">
							<p className="rounded-lg bg-tint px-3 py-2">
								<span className="font-semibold tabular-nums">
									{countLabel(fresh, "command")}
								</span>{" "}
								will be added
								{listed > 0 ? `, ${listed} already in the list` : ""}
								{parsed.repeated > 0
									? `, ${countLabel(parsed.repeated, "repeated line")} left out`
									: ""}
								.
							</p>
							{parsed.unreadable.length > 0 ? (
								<div className="rounded-lg bg-destructive/10 px-3 py-2">
									<p className="font-medium text-destructive">
										{parsed.unreadable.length === 1
											? "1 line cannot be read and will be left out:"
											: `${parsed.unreadable.length} lines cannot be read and will be left out:`}
									</p>
									<ul className="mt-1 space-y-0.5 break-all">
										{parsed.unreadable.slice(0, SHOWN_UNREADABLE).map((bad) => (
											<li key={bad.line}>
												<span className="tabular-nums">Line {bad.line}:</span>{" "}
												{bad.problem}
											</li>
										))}
										{parsed.unreadable.length > SHOWN_UNREADABLE ? (
											<li className="text-muted-foreground">
												and {parsed.unreadable.length - SHOWN_UNREADABLE} more
											</li>
										) : null}
									</ul>
								</div>
							) : null}
						</div>
					) : null}
					{rows.length > 0 ? (
						<div className="max-h-64 overflow-y-auto rounded-lg bg-card">
							<Table aria-label="Preview of the pasted commands">
								<TableHeader>
									<TableRow className="hover:bg-transparent">
										<TableHead className="pl-3" scope="col">
											Command
										</TableHead>
										<TableHead className="hidden md:table-cell" scope="col">
											Alias
										</TableHead>
										<TableHead className="hidden md:table-cell" scope="col">
											Description
										</TableHead>
										<TableHead scope="col">Category</TableHead>
										<TableHead className="pr-3" scope="col">
											Result
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{rows.slice(0, SHOWN_ROWS).map((row) => (
										<TableRow key={row.command.toLowerCase()}>
											<TableCell className="max-w-40 truncate pl-3 font-semibold tabular-nums">
												{row.command}
											</TableCell>
											<TableCell className="hidden max-w-36 truncate text-muted-foreground tabular-nums md:table-cell">
												{row.alias}
											</TableCell>
											<TableCell className="hidden max-w-48 truncate md:table-cell">
												{row.description}
											</TableCell>
											<TableCell className="max-w-32 truncate">
												{row.category}
											</TableCell>
											<TableCell className="pr-3">
												<StatusPill tone={row.listed ? "neutral" : "good"}>
													{row.listed ? "Already listed" : "New"}
												</StatusPill>
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							{rows.length > SHOWN_ROWS ? (
								<p className="px-3 py-2 text-muted-foreground text-xs tabular-nums">
									and {rows.length - SHOWN_ROWS} more lines
								</p>
							) : null}
						</div>
					) : null}
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={add.isPending} type="submit">
							{fresh > 0
								? `Add ${countLabel(fresh, "command")}`
								: "Add commands"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
