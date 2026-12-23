"use client";

import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import { SAMPLE_SETTINGS } from "@/app/(site)/settings/general/general-sample";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import { useSettings } from "@/components/core/use-settings";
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

/**
 * The profile cards of Settings > General on the welcome screen (#1525): a new
 * player sets up the profile here, without a trip to the settings. Render in
 * Suspense: the avatar picker reads the address.
 */
export function SetupProfile() {
	const { data, error, isPending, refetch } = useSettings();
	return (
		<QueryView
			data={data}
			error={error}
			errorTitle="Couldn't load your profile"
			label="Loading your profile"
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE_SETTINGS}
		>
			{(settings) => (
				<div className="space-y-4">
					<ProfileCard data={settings} />
					<PlusProfileSettings data={settings} />
				</div>
			)}
		</QueryView>
	);
}

function ProfileCard({ data }: { data: SettingsResponse }) {
	const [draft, setDraft] = useState<ProfileDraft | null>(null);
	const { identity } = data;
	return (
		<SettingsCard
			description="How you appear across the site and in-game."
			id="profile"
			title="Profile"
		>
			<AvatarChange name={identity.name} steamId={identity.steamId}>
				{(open) => (
					<SettingRow
						description="Your Steam picture, or your own 3D character."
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
			<ProfileForm data={data} draft={draft} email onDraft={setDraft} />
		</SettingsCard>
	);
}
