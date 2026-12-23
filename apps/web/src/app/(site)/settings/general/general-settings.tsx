"use client";

import { Button } from "@hype/ui/components/button";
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
import {
	AvatarChange,
	AvatarChangePicture,
} from "@/components/flair/avatar-change";
import { PlusProfileSettings } from "@/components/loadout/plus-profile-card";
import { QueryView } from "@/components/site/query-state";
import {
	type ProfileDraft,
	ProfileForm,
} from "@/components/social/profile-form";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInvalidateMe } from "@/hooks/use-me";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import {
	deviceZone,
	setViewerZone,
	zoneOffsetName,
	zonePlace,
} from "@/lib/zone";

import { BirthdayCard } from "./birthday-card";
import { EmailCard } from "./email-card";
import { FeaturedStatsCard } from "./featured-stats-card";
import { SAMPLE_SETTINGS } from "./general-sample";
import { NewsCard } from "./news-card";
import { NotificationsCard } from "./notifications-card";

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
					<PlusProfileSettings data={settings} />
					<FeaturedStatsCard steamId={settings.identity.steamId} />
					<EmailCard />
					<NotificationsCard />
					<NewsCard />
					<BirthdayCard data={settings} />
					<PreferencesCard data={settings} />
					<SteamCard data={settings} />
				</div>
			)}
		</QueryView>
	);
}

function ProfileCard({ data }: { data: SettingsResponse }) {
	const [draft, setDraft] = useState<ProfileDraft | null>(null);
	return (
		<SettingsCard
			description="How you appear across the site and in-game."
			id="profile"
			title="Profile"
		>
			<AvatarRow identity={data.identity} />
			{/* Only imported accounts have a legacy numeric ID; never label the
			    SteamID64 as one. */}
			{data.identity.legacyId === null ||
			data.identity.legacyId === undefined ? null : (
				<SettingRow
					description="Accounts imported from titan.tf keep their public numeric ID (random before 2017, sequential after)."
					id="setting-user-id"
					label="User ID"
				>
					<span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-sm">
						<LockIcon className="size-3.5" />
						{data.identity.legacyId}
					</span>
				</SettingRow>
			)}
			<ProfileForm data={data} draft={draft} email onDraft={setDraft} />
		</SettingsCard>
	);
}

/** The timezone choice that follows the browser (#1476). */
const AUTO_ZONE = "auto";
const AUTO_LABEL = "Auto (from your browser)";

/** The picture next to your name: press it, or the button, to change it. */
function AvatarRow({ identity }: { identity: SettingsResponse["identity"] }) {
	return (
		<AvatarChange name={identity.name} steamId={identity.steamId}>
			{(open) => (
				<SettingRow
					description="Your Steam picture, or your own 3D character on a backdrop you pick. It shows on your posts, in chat, on the leaderboards and in the launcher."
					id="setting-avatar"
					label="Avatar"
				>
					<span className="flex items-center gap-4">
						<AvatarChangePicture onClick={open}>
							<UserAvatar className="size-16" user={identity} />
						</AvatarChangePicture>
						<Button onClick={open} size="sm" type="button" variant="outline">
							Change avatar
						</Button>
					</span>
				</SettingRow>
			)}
		</AvatarChange>
	);
}

function PreferencesCard({ data }: { data: SettingsResponse }) {
	const save = useSaveSettings("general");
	useViewerZone(); // the detected zone in the list changes after a flight
	const device = deviceZone();
	const picked = data.general.timezoneAuto ? "" : data.general.timezone;
	// The server renders this card too, and neither its time zone nor its list
	// of zones is the browser's: until the page has hydrated the list holds
	// only the current choice, named the same on both sides (#1132).
	const hydrated = useHydrated();
	const options = useMemo(() => {
		if (!hydrated) {
			return picked
				? [{ label: zoneOffsetName(picked), value: picked }]
				: [{ label: AUTO_LABEL, value: AUTO_ZONE }];
		}
		const zones =
			typeof Intl.supportedValuesOf === "function"
				? Intl.supportedValuesOf("timeZone")
				: ["UTC"];
		// A zone saved from another device that this browser does not list
		// stays choosable.
		const all = picked && !zones.includes(picked) ? [picked, ...zones] : zones;
		return [
			{ label: `${AUTO_LABEL}: ${zonePlace(device)}`, value: AUTO_ZONE },
			...all.map((z) => ({ label: zoneOffsetName(z), value: z })),
		];
	}, [device, hydrated, picked]);
	return (
		<SettingsCard id="preferences" title="Preferences">
			<SettingRow
				description="Every time on titan.tf, in the launcher and on our game servers shows in this zone. Your birthday and the quiet hours of app notifications use it too. Auto follows your browser, also when you travel."
				id="setting-timezone"
				label="Timezone"
			>
				<OptionSelect
					aria-label="Timezone"
					className="min-w-56"
					disabled={save.isPending}
					onChange={(value) => {
						const zone = value === AUTO_ZONE ? null : String(value);
						save.mutate(
							zone
								? { timezone: zone, timezoneFixed: true }
								: { detectedTimezone: deviceZone(), timezoneFixed: false },
							// The site's clock follows at once, before /viewer refetches.
							{ onSuccess: () => setViewerZone(zone) }
						);
					}}
					options={options}
					value={picked || AUTO_ZONE}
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
			description="Your display name comes from Steam. So does your avatar, unless you picked your own 3D character."
			id="steam"
			title="Steam"
		>
			<SettingRow label="Name">
				<span className="text-sm">{data.identity.name}</span>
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
