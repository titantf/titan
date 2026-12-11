"use client";

import { guildNameProblem } from "@hype/contracts/guild-names";
import type { GuildSummary } from "@hype/contracts/guilds";
import type {
	GuildColor,
	GuildEmblem,
	GuildJoinMode,
} from "@hype/contracts/guilds-limits";
import {
	GUILD_COLORS,
	GUILD_DESCRIPTION_MAX,
	GUILD_NAME_MAX,
	GUILD_RESERVED_TAGS,
	GUILD_TAG_RE,
	normalizeGuildTag,
} from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";

import { ColorPicker, EmblemPicker, JoinModePicker } from "./pickers";
import { useGuildAction } from "./use-guild-action";

function tagProblem(raw: string): string | null {
	const tag = normalizeGuildTag(raw);
	if (!GUILD_TAG_RE.test(tag)) {
		return "Use 2 to 5 letters or digits.";
	}
	if (GUILD_RESERVED_TAGS.includes(tag)) {
		return "This tag is reserved.";
	}
	return null;
}

/** "Create guild" button + dialog (signed in, in no guild). */
export function CreateGuildDialog() {
	const router = useRouter();
	const form = useFormErrors();
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [tag, setTag] = useState("");
	const [description, setDescription] = useState("");
	const [color, setColor] = useState<GuildColor>(GUILD_COLORS[5]);
	const [emblem, setEmblem] = useState<GuildEmblem>("shield");
	const [joinMode, setJoinMode] = useState<GuildJoinMode>("request");

	const create = useGuildAction(
		() =>
			api.post<{ guild: GuildSummary }>("/api/guilds", {
				color,
				description,
				emblem,
				joinMode,
				name,
				tag,
			}),
		{
			onDone: () => {
				setOpen(false);
				router.push(
					`/guilds/${encodeURIComponent(normalizeGuildTag(tag))}` as Route
				);
			},
			success: "Guild created.",
		}
	);

	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" />}>
				<PlusIcon /> Create guild
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => create.mutate(),
						() => ({
							"guild-name": guildNameProblem(name),
							"guild-tag": tagProblem(tag),
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>Create a guild</DialogTitle>
						<DialogDescription>
							Up to 50 members. Your tag shows next to every member's name.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="guild-name">Name</FieldLabel>
						<Input
							autoComplete="off"
							id="guild-name"
							maxLength={GUILD_NAME_MAX}
							onChange={(e) => {
								setName(e.target.value);
								form.clear("guild-name");
							}}
							value={name}
							{...form.invalid("guild-name")}
						/>
						{form.error("guild-name")}
					</Field>
					<Field>
						<FieldLabel htmlFor="guild-tag">Tag</FieldLabel>
						<Input
							autoComplete="off"
							className="w-32 uppercase"
							id="guild-tag"
							maxLength={5}
							onChange={(e) => {
								setTag(e.target.value);
								form.clear("guild-tag");
							}}
							value={tag}
							{...form.invalid("guild-tag")}
						/>
						<FieldDescription>2 to 5 letters or digits.</FieldDescription>
						{form.error("guild-tag")}
					</Field>
					<Field>
						<FieldLabel htmlFor="guild-description">
							Description (optional)
						</FieldLabel>
						<Textarea
							id="guild-description"
							maxLength={GUILD_DESCRIPTION_MAX}
							onChange={(e) => setDescription(e.target.value)}
							rows={3}
							value={description}
						/>
					</Field>
					<EmblemPicker
						color={color}
						name="guild-emblem"
						onChange={setEmblem}
						value={emblem}
					/>
					<ColorPicker name="guild-color" onChange={setColor} value={color} />
					<JoinModePicker
						name="guild-join"
						onChange={setJoinMode}
						value={joinMode}
					/>
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={create.isPending} type="submit">
							Create
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
