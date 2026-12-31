"use client";

import {
	COMMAND_LIMITS,
	DEFAULT_COMMAND_CATEGORY,
	type StaffCommand,
} from "@hype/contracts/staff-maps-commands";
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
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import type { CommandItem } from "../types";
import { COMMANDS_KEY, findCommand } from "./commands-model";
import { NamePicker } from "./name-picker";

/**
 * Add one chat command, or edit one (`command` set). The category is picked
 * from the ones in use or typed new. Mount with a fresh `key` each time.
 */
export function CommandDialog({
	command,
	existing,
	categories,
	defaultCategory,
	open,
	onOpenChange,
}: {
	command: CommandItem | null;
	/** The whole list, to say at once when a name is taken. */
	existing: readonly CommandItem[];
	categories: readonly string[];
	/** Category a new command starts in (the category being looked at). */
	defaultCategory: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [name, setName] = useState(command?.command ?? "");
	const [alias, setAlias] = useState(command?.alias ?? "");
	const [description, setDescription] = useState(command?.description ?? "");
	const [category, setCategory] = useState(
		command?.category ?? defaultCategory
	);
	const form = useFormErrors();
	const save = useMutation({
		mutationFn: () => {
			const body = {
				alias: alias.trim(),
				category: category.trim() || DEFAULT_COMMAND_CATEGORY,
				command: name.trim(),
				description: description.trim(),
			};
			return command
				? api.patch<StaffCommand>(`/api/servers/admin/commands/${command.id}`, {
						...body,
						// As the form read it: refused when somebody changed it since.
						loaded: {
							alias: command.alias,
							category: command.category,
							command: command.command,
							description: command.description,
						},
					})
				: api.post<StaffCommand>("/api/servers/admin/commands", body);
		},
		onError: (error) => {
			toast.error(errorMessage(error, "Could not save the command"));
			// Somebody else may have changed it: the list then shows theirs.
			queryClient.invalidateQueries({ queryKey: COMMANDS_KEY });
		},
		onSuccess: (saved) => {
			toast.success(
				command ? `Saved ${saved.command}` : `Added ${saved.command}`
			);
			onOpenChange(false);
			// Opened again before the list is back, it has the saved text.
			changeLists<CommandItem>(
				queryClient,
				COMMANDS_KEY,
				(item) => item.id === saved.id,
				() => saved
			);
			queryClient.invalidateQueries({ queryKey: COMMANDS_KEY });
		},
	});
	const nameProblem = () => {
		if (!name.trim()) {
			return "This field is required.";
		}
		const taken = findCommand(existing, name, command?.id);
		return taken
			? `${taken.command} is already in the list, under ${taken.category}.`
			: null;
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => save.mutate(),
						() => ({ "command-name": nameProblem() })
					)}
				>
					<DialogHeader>
						<DialogTitle className="break-words leading-snug">
							{command ? `Edit ${command.command}` : "Add a command"}
						</DialogTitle>
						<DialogDescription>
							Players read this on the Commands page.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="command-name">Command</FieldLabel>
						<Input
							autoComplete="off"
							className="tabular-nums"
							id="command-name"
							maxLength={COMMAND_LIMITS.command}
							onChange={(e) => {
								setName(e.target.value);
								form.clear("command-name");
							}}
							placeholder="!rank"
							required
							spellCheck={false}
							value={name}
							{...form.invalid("command-name")}
						/>
						{form.error("command-name")}
					</Field>
					<Field>
						<FieldLabel htmlFor="command-alias">Alias (optional)</FieldLabel>
						<Input
							autoComplete="off"
							className="tabular-nums"
							id="command-alias"
							maxLength={COMMAND_LIMITS.alias}
							onChange={(e) => setAlias(e.target.value)}
							placeholder="!pos, !level"
							spellCheck={false}
							value={alias}
						/>
						<FieldDescription>
							Other ways to type it, separated by commas.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="command-description">
							Description (optional)
						</FieldLabel>
						<Textarea
							id="command-description"
							maxLength={COMMAND_LIMITS.description}
							onChange={(e) => setDescription(e.target.value)}
							placeholder="Show your rank"
							rows={3}
							value={description}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="command-category">Category</FieldLabel>
						<NamePicker
							id="command-category"
							label="Category"
							maxLength={COMMAND_LIMITS.category}
							names={
								categories.includes(DEFAULT_COMMAND_CATEGORY)
									? categories
									: [...categories, DEFAULT_COMMAND_CATEGORY]
							}
							onPick={setCategory}
							placeholder={DEFAULT_COMMAND_CATEGORY}
							search="Search or type a new one"
							value={category}
						/>
						<FieldDescription>
							Pick one in use or type a new one. Without one it is{" "}
							{DEFAULT_COMMAND_CATEGORY}.
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							{command ? "Save command" : "Add command"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
