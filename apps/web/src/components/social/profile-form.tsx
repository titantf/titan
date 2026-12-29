"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import type { Dispatch, FormEvent, SetStateAction } from "react";

import { SendError } from "@/components/core/send-error";
import type { SettingsResponse } from "@/components/core/types";
import { errorMessage, useSaveSettings } from "@/components/core/use-settings";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useInGame } from "@/hooks/use-in-game";
import { useT } from "@/i18n/provider";

/** The longest biography the server keeps (services/core/settings.ts). */
const BIO_MAX = 5000;

/** Only what the player typed: the rest can change in another tab meanwhile. */
export type ProfileDraft = Partial<SettingsResponse["general"]>;

/** The typed fields that differ from `other`, but for the one `hidden` here. */
export const draftBeside = (
	draft: ProfileDraft | null,
	other: ProfileDraft,
	hidden?: keyof ProfileDraft
): ProfileDraft =>
	Object.fromEntries(
		Object.entries(draft ?? {}).filter(
			([key, value]) =>
				key !== hidden && other[key as keyof ProfileDraft] !== value
		)
	) as ProfileDraft;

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
	onDraft: Dispatch<SetStateAction<ProfileDraft | null>>;
	onSaved?: () => void;
}) {
	const t = useT();
	const save = useSaveSettings("general");
	// The email needs the normal Steam sign-in (#1561): not shown or sent.
	const inGame = useInGame();
	const form = { ...data.general, ...draft };
	const set = (part: ProfileDraft) => onDraft((now) => ({ ...now, ...part }));
	const bioTooLong = form.bio.length > BIO_MAX;
	// An address typed in Settings waits there: here nobody sees it go.
	const changed = draftBeside(
		draft,
		data.general,
		email && !inGame ? undefined : "contactEmail"
	);
	const dirty = Object.keys(changed).length > 0;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await save.mutateAsync(changed);
			// What was typed while the save ran stays.
			onDraft((now) => draftBeside(now, changed));
			onSaved?.();
		} catch {
			// useSaveSettings said why; the text stays for another try.
		}
	};
	return (
		<form className="space-y-4 py-3" onSubmit={submit}>
			<div className={cn("grid gap-4", email && "sm:grid-cols-2")}>
				<div className="space-y-1.5">
					<Label htmlFor="username">{t("Username")}</Label>
					<Input
						id="username"
						maxLength={32}
						onChange={(e) =>
							set({ username: e.target.value.replace(/[^a-z0-9]/gi, "") })
						}
						placeholder={t("letters and numbers")}
						value={form.username}
					/>
					<p className="text-muted-foreground text-xs">
						{t("Your @handle. Typing @ finds you by it or by your name.")}
					</p>
				</div>
				{email && inGame ? (
					<div className="space-y-1.5">
						<p className="font-medium text-sm">{t("Email")}</p>
						<SteamSignInButton />
					</div>
				) : null}
				{email && !inGame ? (
					<div className="space-y-1.5">
						<Label htmlFor="email">{t("Email")}</Label>
						<Input
							id="email"
							maxLength={254}
							onChange={(e) => set({ contactEmail: e.target.value.trim() })}
							placeholder="you@example.com"
							type="email"
							value={form.contactEmail}
						/>
						<p className="text-muted-foreground text-xs">
							{t("Never shown to other players.")}
						</p>
					</div>
				) : null}
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="status">{t("Status")}</Label>
				<Input
					id="status"
					maxLength={140}
					onChange={(e) => set({ statusText: e.target.value })}
					placeholder={t("What's on your mind?")}
					value={form.statusText}
				/>
				<p className="text-muted-foreground text-xs">
					{t("Shown on your profile and in-game.")}
				</p>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="bio">{t("Biography")}</Label>
				<MarkdownEditor
					flavor="rich"
					id="bio"
					maxLength={BIO_MAX}
					onChange={(bio) => set({ bio })}
					rows={6}
					value={form.bio}
				/>
			</div>
			<SendError error={save.error} say={errorMessage} />
			<div className="flex justify-end gap-2">
				<Button
					busy={save.isPending}
					disabled={!dirty}
					// Clears what shows here: an address typed in Settings stays there.
					onClick={() => onDraft((now) => draftBeside(now, changed))}
					type="button"
					variant="ghost"
				>
					{t("Reset")}
				</Button>
				<Button
					busy={save.isPending}
					disabled={!dirty || bioTooLong}
					type="submit"
				>
					{t("Save profile")}
				</Button>
			</div>
		</form>
	);
}
