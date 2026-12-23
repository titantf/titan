"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import type { FormEvent } from "react";

import type { SettingsResponse } from "@/components/core/types";
import { useSaveSettings } from "@/components/core/use-settings";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useInGame } from "@/hooks/use-in-game";

/** The longest biography the server keeps (services/core/settings.ts). */
const BIO_MAX = 5000;

export type ProfileDraft = SettingsResponse["general"];

/**
 * Username, status and biography: the form of Settings > General and of "Edit
 * profile" on the profile (#1525). The page holds the draft (null: nothing
 * typed yet), so what was typed outlives a dialog that was closed.
 */
export function ProfileForm({
	data,
	draft,
	email = false,
	onDraft,
	onSaved,
}: {
	data: SettingsResponse;
	draft: ProfileDraft | null;
	/** With the email address, which no profile shows. */
	email?: boolean;
	onDraft: (draft: ProfileDraft | null) => void;
	onSaved?: () => void;
}) {
	const save = useSaveSettings("general");
	// The email needs the normal Steam sign-in (#1561): not shown or sent.
	const inGame = useInGame();
	const form = draft ?? data.general;
	const set = (part: Partial<ProfileDraft>) => onDraft({ ...form, ...part });
	const bioTooLong = form.bio.length > BIO_MAX;
	const dirty =
		form.username !== data.general.username ||
		form.contactEmail !== data.general.contactEmail ||
		form.statusText !== data.general.statusText ||
		form.bio !== data.general.bio;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await save.mutateAsync({
				bio: form.bio,
				statusText: form.statusText,
				username: form.username,
				...(email && !inGame ? { contactEmail: form.contactEmail } : {}),
			});
			onSaved?.();
		} catch {
			// useSaveSettings said why; the text stays for another try.
		}
	};
	return (
		<form className="space-y-4 py-3" onSubmit={submit}>
			<div className={cn("grid gap-4", email && "sm:grid-cols-2")}>
				<div className="space-y-1.5">
					<Label htmlFor="username">Username</Label>
					<Input
						id="username"
						maxLength={32}
						onChange={(e) =>
							set({ username: e.target.value.replace(/[^a-z0-9]/gi, "") })
						}
						placeholder="letters and numbers"
						value={form.username}
					/>
					<p className="text-muted-foreground text-xs">
						Your @handle. Typing @ finds you by it or by your name.
					</p>
				</div>
				{email && inGame ? (
					<div className="space-y-1.5">
						<p className="font-medium text-sm">Email</p>
						<SteamSignInButton />
					</div>
				) : null}
				{email && !inGame ? (
					<div className="space-y-1.5">
						<Label htmlFor="email">Email</Label>
						<Input
							id="email"
							maxLength={254}
							onChange={(e) => set({ contactEmail: e.target.value.trim() })}
							placeholder="you@example.com"
							type="email"
							value={form.contactEmail}
						/>
						<p className="text-muted-foreground text-xs">
							Never shown to other players.
						</p>
					</div>
				) : null}
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="status">Status</Label>
				<Input
					id="status"
					maxLength={140}
					onChange={(e) => set({ statusText: e.target.value })}
					placeholder="What's on your mind?"
					value={form.statusText}
				/>
				<p className="text-muted-foreground text-xs">
					Shown on your profile and in-game.
				</p>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="bio">Biography</Label>
				<MarkdownEditor
					flavor="rich"
					id="bio"
					maxLength={BIO_MAX}
					onChange={(bio) => set({ bio })}
					rows={6}
					value={form.bio}
				/>
			</div>
			<div className="flex justify-end gap-2">
				<Button
					disabled={!dirty || save.isPending}
					onClick={() => onDraft(null)}
					type="button"
					variant="ghost"
				>
					Reset
				</Button>
				<Button disabled={!dirty || bioTooLong || save.isPending} type="submit">
					Save profile
				</Button>
			</div>
		</form>
	);
}
