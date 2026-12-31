"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockIcon, RefreshCwIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo } from "react";
import { CopyButton } from "@/components/core/copy-button";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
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
import { QueryView } from "@/components/site/query-state";
import { ProfileForm } from "@/components/social/profile-form";
import { useProfileDraft } from "@/components/social/use-profile-draft";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInvalidateMe } from "@/hooks/use-me";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { useHasLanguages, useI18n, useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import {
	deviceZone,
	setViewerZone,
	zoneOffsetName,
	zonePlace,
} from "@/lib/zone";

import { AgeCard } from "./age-card";
import { BirthdayCard } from "./birthday-card";
import { FeaturedStatsCard } from "./featured-stats-card";
import { SAMPLE_SETTINGS } from "./general-sample";
import { LanguageSelect } from "./language-select";

// It waits for its own settings behind this same placeholder, so its code can
// come after the page.
const PlusProfileSettings = dynamic(
	() =>
		import("@/components/loadout/plus-profile-card").then(
			(module) => module.PlusProfileSettings
		),
	{ loading: () => <SettingsSkeleton rows={2} /> }
);

// These three show nothing until their own data is here, so their code comes
// after the page too (#966).
const EmailCard = dynamic(
	() => import("./email-card").then((module) => module.EmailCard),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);
const NewsCard = dynamic(
	() => import("./news-card").then((module) => module.NewsCard),
	{ loading: () => null }
);

const NotificationsCard = dynamic(
	() =>
		import("./notifications-card").then((module) => module.NotificationsCard),
	{ loading: () => null }
);

export function GeneralSettings({
	initial,
}: {
	/** What the page read, for the first paint. */
	initial?: SettingsResponse;
}) {
	const t = useT();
	const { lang } = useI18n();
	const { data, error, isPending, refetch } = useSettings(initial);
	return (
		<QueryView
			data={data}
			error={error}
			errorTitle={t("Couldn't load your settings")}
			label={t("Loading your settings")}
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE_SETTINGS}
		>
			{(settings) => (
				<div className="space-y-4" lang={lang}>
					<ProfileCard data={settings} />
					<PlusProfileSettings data={settings} />
					<FeaturedStatsCard steamId={settings.identity.steamId} />
					<EmailCard />
					<NotificationsCard />
					<NewsCard />
					<BirthdayCard data={settings} />
					<AgeCard />
					<PreferencesCard data={settings} />
					<SteamCard data={settings} />
				</div>
			)}
		</QueryView>
	);
}

function ProfileCard({ data }: { data: SettingsResponse }) {
	const t = useT();
	const [draft, setDraft] = useProfileDraft();
	return (
		<SettingsCard
			description={t("How you appear across the site and in-game.")}
			id="profile"
			title={t("Profile")}
		>
			<AvatarRow identity={data.identity} />
			{/* Only imported accounts have a legacy numeric ID; never label the
			    SteamID64 as one. */}
			{data.identity.legacyId === null ||
			data.identity.legacyId === undefined ? null : (
				<SettingRow
					description={t(
						"Accounts imported from titan.tf keep their public numeric ID (random before 2017, sequential after)."
					)}
					id="setting-user-id"
					label={t("User ID")}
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
	const t = useT();
	return (
		<AvatarChange name={identity.name} steamId={identity.steamId}>
			{(open) => (
				<SettingRow
					// Avatar frames stick out above the picture, which goes under the
					// text on phones and on narrow tablets.
					className="max-sm:gap-6 sm:gap-y-6"
					description={t(
						"Your Steam picture, or your own 3D character on a backdrop you pick. It shows on your posts, in chat, on the leaderboards and in the launcher."
					)}
					id="setting-avatar"
					label={t("Avatar")}
				>
					<span className="flex items-center gap-4">
						<AvatarChangePicture onClick={open}>
							<UserAvatar className="size-16" user={identity} />
						</AvatarChangePicture>
						<Button onClick={open} size="sm" type="button" variant="outline">
							{t("Change avatar")}
						</Button>
					</span>
				</SettingRow>
			)}
		</AvatarChange>
	);
}

function PreferencesCard({ data }: { data: SettingsResponse }) {
	// The React Compiler would read `deviceZone()` once and keep it (#1476).
	"use no memo";
	const t = useT();
	const hasLanguages = useHasLanguages();
	const save = useSaveSettings("general");
	useViewerZone(); // the detected zone in the list changes after a flight
	const device = deviceZone();
	const picked = data.general.timezoneAuto ? "" : data.general.timezone;
	// What was just picked shows while it is being saved (#1533).
	const saving = save.isPending
		? String(save.variables.timezone ?? AUTO_ZONE)
		: null;
	// The server renders this card too, and neither its time zone nor its list
	// of zones is the browser's: until the page has hydrated the list holds
	// only the current choice, named the same on both sides (#1132).
	const hydrated = useHydrated();
	const autoLabel = t(AUTO_LABEL);
	const options = useMemo(() => {
		if (!hydrated) {
			return picked
				? [{ label: zoneOffsetName(picked), value: picked }]
				: [{ label: autoLabel, value: AUTO_ZONE }];
		}
		const zones =
			typeof Intl.supportedValuesOf === "function"
				? Intl.supportedValuesOf("timeZone")
				: ["UTC"];
		// A zone saved from another device that this browser does not list
		// stays choosable.
		const all = picked && !zones.includes(picked) ? [picked, ...zones] : zones;
		return [
			{ label: `${autoLabel}: ${zonePlace(device)}`, value: AUTO_ZONE },
			...all.map((z) => ({ label: zoneOffsetName(z), value: z })),
		];
	}, [autoLabel, device, hydrated, picked]);
	return (
		<SettingsCard id="preferences" title={t("Preferences")}>
			{hasLanguages && (
				<SettingRow
					description={t(
						"The language of the menu and of this page. We add more pages over time."
					)}
					id="setting-language"
					label={t("Language")}
				>
					<LanguageSelect saved={data.general.language} />
				</SettingRow>
			)}
			<SettingRow
				description={t(
					"Every time on titan.tf, in the launcher and on our game servers shows in this zone. Your birthday and the quiet hours of app notifications use it too. Auto follows your browser, also when you travel."
				)}
				id="setting-timezone"
				label={t("Timezone")}
			>
				<OptionSelect
					aria-label={t("Timezone")}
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
					value={saving ?? (picked || AUTO_ZONE)}
				/>
			</SettingRow>
		</SettingsCard>
	);
}

function SteamCard({ data }: { data: SettingsResponse }) {
	const t = useT();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const refresh = useMutation({
		mutationFn: () =>
			api.post<{ avatar: string; name: string }>(
				"/api/core/settings/steam-refresh"
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: ({ avatar, name }) => {
			toast.success(t("Profile updated from Steam"));
			queryClient.setQueryData<SettingsResponse>(
				SETTINGS_QUERY_KEY,
				(old) => old && { ...old, identity: { ...old.identity, avatar, name } }
			);
			queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
			invalidateMe();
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
					busy={refresh.isPending}
					onClick={() => refresh.mutate()}
					size="sm"
					variant="outline"
				>
					<RefreshCwIcon
						className={refresh.isPending ? "animate-spin" : undefined}
					/>
					{t("Update from Steam")}
				</Button>
			}
			description={t(
				"Your display name comes from Steam. So does your avatar, unless you picked your own 3D character."
			)}
			id="steam"
			title="Steam"
		>
			<SettingRow label={t("Name")}>
				<span className="text-sm">{data.identity.name}</span>
			</SettingRow>
			{ids.map(([label, value]) => (
				<SettingRow key={label} label={label}>
					<span className="font-mono text-muted-foreground text-sm">
						{value}
					</span>
					<CopyButton label={t("Copy {name}", { name: label })} value={value} />
				</SettingRow>
			))}
		</SettingsCard>
	);
}
