"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockIcon, RefreshCwIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { CopyButton } from "@/components/core/copy-button";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
} from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import {
	errorMessage,
	SETTINGS_QUERY_KEY,
	useSaveSettings,
	useSettings,
} from "@/components/core/use-settings";
import { UserAvatar } from "@/components/core/user-chip";
import { QueryView } from "@/components/site/query-state";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { BirthdayCard } from "./birthday-card";
import { EmailCard } from "./email-card";
import { SAMPLE_SETTINGS } from "./general-sample";

export function GeneralSettings() {
	const { data, error, isPending, refetch } = useSettings();
	return (
		<QueryView
			data={data}
			error={error}
			errorTitle="Couldn't load your settings"
			label="Loading your settings"
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE_SETTINGS}
		>
			{(settings) => (
				<div className="space-y-4">
					<ProfileCard data={settings} />
					<EmailCard />
					<BirthdayCard data={settings} />
					<PreferencesCard data={settings} />
					<SteamCard data={settings} />
				</div>
			)}
		</QueryView>
	);
}

/** The longest biography the server keeps (services/core/settings.ts). */
const BIO_MAX = 5000;

function ProfileCard({ data }: { data: SettingsResponse }) {
	const [form, setForm] = useState(data.general);
	const save = useSaveSettings("general");
	const bioTooLong = form.bio.length > BIO_MAX;
	const dirty =
		form.username !== data.general.username ||
		form.contactEmail !== data.general.contactEmail ||
		form.statusText !== data.general.statusText ||
		form.bio !== data.general.bio;
	return (
		<SettingsCard
			description="How you appear across the site and in-game."
			title="Profile"
		>
			{/* Only imported accounts have a legacy numeric ID; never label the
			    SteamID64 as one. */}
			{data.identity.legacyId === null ||
			data.identity.legacyId === undefined ? null : (
				<SettingRow
					description="Accounts imported from titan.tf keep their public numeric ID (random before 2017, sequential after)."
					label="User ID"
				>
					<span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-sm">
						<LockIcon className="size-3.5" />
						{data.identity.legacyId}
					</span>
				</SettingRow>
			)}
			<form
				className="space-y-4 py-3"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate({
						bio: form.bio,
						contactEmail: form.contactEmail,
						statusText: form.statusText,
						username: form.username,
					});
				}}
			>
				<div className="grid gap-4 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="username">Username</Label>
						<Input
							id="username"
							maxLength={32}
							onChange={(e) =>
								setForm({
									...form,
									username: e.target.value.replace(/[^a-z0-9]/gi, ""),
								})
							}
							placeholder="letters and numbers"
							value={form.username}
						/>
						<p className="text-muted-foreground text-xs">
							Unique handle used for @mentions.
						</p>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor="email">Email</Label>
						<Input
							id="email"
							maxLength={254}
							onChange={(e) =>
								setForm({ ...form, contactEmail: e.target.value.trim() })
							}
							placeholder="you@example.com"
							type="email"
							value={form.contactEmail}
						/>
						<p className="text-muted-foreground text-xs">
							Never shown to other players.
						</p>
					</div>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor="status">Status</Label>
					<Input
						id="status"
						maxLength={140}
						onChange={(e) => setForm({ ...form, statusText: e.target.value })}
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
						onChange={(bio) => setForm({ ...form, bio })}
						rows={6}
						value={form.bio}
					/>
				</div>
				<div className="flex justify-end gap-2">
					<Button
						disabled={!dirty || save.isPending}
						onClick={() => setForm(data.general)}
						type="button"
						variant="ghost"
					>
						Reset
					</Button>
					<Button
						disabled={!dirty || bioTooLong || save.isPending}
						type="submit"
					>
						Save profile
					</Button>
				</div>
			</form>
		</SettingsCard>
	);
}

function PreferencesCard({ data }: { data: SettingsResponse }) {
	const save = useSaveSettings("general");
	const options = useMemo(() => {
		const zones =
			typeof Intl.supportedValuesOf === "function"
				? Intl.supportedValuesOf("timeZone")
				: ["UTC"];
		return [
			{ label: "Automatic (browser)", value: "" },
			...zones.map((z) => ({ label: z.replace(/_/g, " "), value: z })),
		];
	}, []);
	return (
		<SettingsCard title="Preferences">
			<SettingRow
				description="Used for your birthday and the quiet hours of app notifications. Automatic counts as UTC for your birthday."
				label="Timezone"
			>
				<OptionSelect
					aria-label="Timezone"
					className="min-w-56"
					disabled={save.isPending}
					onChange={(timezone) => save.mutate({ timezone })}
					options={options}
					value={data.general.timezone}
				/>
			</SettingRow>
		</SettingsCard>
	);
}

function SteamCard({ data }: { data: SettingsResponse }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const refresh = useMutation({
		mutationFn: () =>
			api.post<{ avatar: string; name: string }>(
				"/api/core/settings/steam-refresh"
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("Profile updated from Steam");
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY }),
				invalidateMe(),
			]);
		},
	});
	const ids: [string, string][] = [
		["SteamID", data.identity.steam2],
		["SteamID3", data.identity.steam3],
		["SteamID64", data.identity.steamId],
	];
	return (
		<SettingsCard
			action={
				<Button
					disabled={refresh.isPending}
					onClick={() => refresh.mutate()}
					size="sm"
					variant="outline"
				>
					<RefreshCwIcon
						className={refresh.isPending ? "animate-spin" : undefined}
					/>
					Update from Steam
				</Button>
			}
			description="Your avatar and display name come from Steam."
			title="Steam"
		>
			<SettingRow label="Avatar & name">
				<span className="inline-flex items-center gap-2 text-sm">
					<UserAvatar className="size-8" user={data.identity} />
					{data.identity.name}
				</span>
			</SettingRow>
			{ids.map(([label, value]) => (
				<SettingRow key={label} label={label}>
					<span className="font-mono text-muted-foreground text-sm">
						{value}
					</span>
					<CopyButton label={`Copy ${label}`} value={value} />
				</SettingRow>
			))}
		</SettingsCard>
	);
}
