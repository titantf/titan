"use client";

import type { GuildDetail } from "@hype/contracts/guilds";
import type {
	GuildColor,
	GuildEmblem,
	GuildJoinMode,
} from "@hype/contracts/guilds-limits";
import { GUILD_DESCRIPTION_MAX } from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";

import { ColorPicker, EmblemPicker, JoinModePicker } from "./pickers";
import { useGuildAction } from "./use-guild-action";

const STEAMID64_RE = /^\d{17}$/u;

type Detail = GuildDetail;

const base = (tag: string) => `/api/guilds/${encodeURIComponent(tag)}`;

/** Owner: description, emblem, colour and join mode. */
export function SettingsDialog({ detail }: { detail: Detail }) {
	const { guild } = detail;
	const [open, setOpen] = useState(false);
	const [description, setDescription] = useState(guild.description);
	const [color, setColor] = useState(guild.color as GuildColor);
	const [emblem, setEmblem] = useState(guild.emblem as GuildEmblem);
	const [joinMode, setJoinMode] = useState<GuildJoinMode>(guild.joinMode);
	const save = useGuildAction(
		() => api.patch(base(guild.tag), { color, description, emblem, joinMode }),
		{ onDone: () => setOpen(false), success: "Settings saved." }
	);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Settings
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate();
					}}
				>
					<DialogHeader>
						<DialogTitle>Guild settings</DialogTitle>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="guild-settings-description">
							Description
						</FieldLabel>
						<Textarea
							id="guild-settings-description"
							maxLength={GUILD_DESCRIPTION_MAX}
							onChange={(e) => setDescription(e.target.value)}
							rows={3}
							value={description}
						/>
					</Field>
					<EmblemPicker
						color={color}
						name="guild-settings-emblem"
						onChange={setEmblem}
						value={emblem}
					/>
					<ColorPicker
						name="guild-settings-color"
						onChange={setColor}
						value={color}
					/>
					<JoinModePicker
						name="guild-settings-join"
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
						<Button disabled={save.isPending} type="submit">
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Officer or owner: invite a player by SteamID64. */
export function InviteDialog({ tag }: { tag: string }) {
	const form = useFormErrors();
	const [open, setOpen] = useState(false);
	const [steamId, setSteamId] = useState("");
	const invite = useGuildAction(
		() =>
			api.post<{ status: "invited" | "joined" }>(`${base(tag)}/invites`, {
				steamId: steamId.trim(),
			}),
		{
			onDone: () => {
				setSteamId("");
				setOpen(false);
			},
			success: "Invite sent.",
		}
	);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Invite
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => invite.mutate(),
						() => ({
							"guild-invite-steamid": STEAMID64_RE.test(steamId.trim())
								? null
								: "Enter the player's SteamID64 (17 digits).",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>Invite a player</DialogTitle>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="guild-invite-steamid">SteamID64</FieldLabel>
						<Input
							autoComplete="off"
							id="guild-invite-steamid"
							inputMode="numeric"
							maxLength={17}
							onChange={(e) => {
								setSteamId(e.target.value);
								form.clear("guild-invite-steamid");
							}}
							value={steamId}
							{...form.invalid("guild-invite-steamid")}
						/>
						{form.error("guild-invite-steamid")}
					</Field>
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={invite.isPending} type="submit">
							Send invite
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
