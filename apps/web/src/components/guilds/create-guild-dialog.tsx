"use client";

import {
	guildNameProblem,
	guildTagReserved,
} from "@hype/contracts/guild-names";
import type { GuildSummary } from "@hype/contracts/guilds";
import {
	GUILD_COLORS,
	GUILD_DESCRIPTION_MAX,
	GUILD_NAME_MAX,
	GUILD_TAG_RE,
	type GuildColor,
	type GuildEmblem,
	type GuildJoinMode,
	normalizeGuildTag,
} from "@hype/contracts/guilds-limits";
import { GUILD_BASE_SEATS } from "@hype/contracts/guilds-rules";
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

import { SendError } from "@/components/core/send-error";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";

import { ColorPicker, EmblemPicker, JoinModePicker } from "./pickers";
import { useGuildAction } from "./use-guild-action";

const START = {
	color: GUILD_COLORS[5] as GuildColor,
	description: "",
	emblem: "shield" as GuildEmblem,
	joinMode: "request" as GuildJoinMode,
	name: "",
	tag: "",
};

function tagProblem(raw: string): string | null {
	const tag = normalizeGuildTag(raw);
	if (!GUILD_TAG_RE.test(tag)) {
		return "Use 2 to 5 letters or digits.";
	}
	if (guildTagReserved(tag)) {
		return "This tag is reserved.";
	}
	return null;
}

/** "Create guild" button + dialog (signed in, in no guild). */
export function CreateGuildDialog() {
	const router = useRouter();
	const form = useFormErrors();
	const [open, setOpen] = useState(false);
	const { data: me } = useMe();
	const [draft, setDraft, clearDraft] = useSessionDraft(
		draftKey("guild-draft", me?.user.id),
		START
	);
	const { color, description, emblem, joinMode, name, tag } = draft;
	const set = (part: Partial<typeof START>) =>
		setDraft((now) => ({ ...now, ...part }));

	const create = useGuildAction(
		() => api.post<{ guild: GuildSummary }>("/api/guilds", draft),
		{
			onDone: () => {
				clearDraft();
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
							Up to {GUILD_BASE_SEATS} members. Your tag shows next to every
							member's name.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="guild-name">Name</FieldLabel>
						<Input
							autoComplete="off"
							id="guild-name"
							maxLength={GUILD_NAME_MAX}
							onChange={(e) => {
								set({ name: e.target.value });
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
								set({ tag: e.target.value });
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
							onChange={(e) => set({ description: e.target.value })}
							rows={3}
							value={description}
						/>
					</Field>
					<EmblemPicker
						color={color}
						name="guild-emblem"
						onChange={(next) => set({ emblem: next })}
						value={emblem}
					/>
					<ColorPicker
						name="guild-color"
						onChange={(next) => set({ color: next })}
						value={color}
					/>
					<JoinModePicker
						name="guild-join"
						onChange={(next) => set({ joinMode: next })}
						value={joinMode}
					/>
					<SendError error={create.error} />
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={create.isPending} type="submit">
							Create
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
