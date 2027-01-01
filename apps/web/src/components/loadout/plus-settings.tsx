"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { SparklesIcon } from "lucide-react";
import Link from "next/link";

import { PlusDiscordRow } from "@/components/commerce/plus-discord";
import { PlusPrice } from "@/components/commerce/plus-price";
import {
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import { usePlayerSettings } from "@/components/core/use-player-settings";
import { useSettings } from "@/components/core/use-settings";
import { QueryError } from "@/components/site/query-state";

import { PlusInGameForm, PlusInGameTry } from "./plus-in-game";
import { PlusProfileCard } from "./plus-profile-card";

/**
 * Every Titan+ setting: the Discord role, the profile card (also in
 * Settings > General) and the in-game card. Drawn on the Titan+ page's Your
 * perks tab and in the Loadout's Website part; one component, one set of data.
 */
export function PlusSettings({
	returnTo = "/loadout/website",
}: {
	/** Where the Discord link comes back to. */
	returnTo?: string;
}) {
	const account = useSettings();
	const settings = usePlayerSettings({ onFocus: true });
	if (account.isPending || settings.isPending) {
		return <SettingsSkeleton rows={2} />;
	}
	if (!(account.data && settings.data)) {
		return (
			<QueryError
				error={account.error ?? settings.error}
				onRetry={() => {
					account.refetch();
					settings.refetch();
				}}
				title="Couldn't load your settings"
			/>
		);
	}
	const props = { data: account.data, settings: settings.data };
	return (
		<div className="space-y-4">
			<PlusDiscordRow returnTo={returnTo} signedIn />
			{account.data.plus.active ? (
				<>
					<PlusProfileCard {...props} />
					<PlusInGameForm {...props} />
				</>
			) : (
				<>
					<SettingsCard
						description="Cosmetic perks for supporters."
						title="Titan+"
					>
						<div className="flex flex-col items-start gap-3 py-4">
							<p className="text-muted-foreground text-sm">
								Custom profile URL and banner, name colour, in-game title,
								trails and target HUD colour are available to Titan+ members
								<PlusPrice before=", for " />.
							</p>
							<Link className={buttonVariants({ size: "sm" })} href="/plus">
								<SparklesIcon />
								Get Titan+
							</Link>
						</div>
					</SettingsCard>
					<PlusProfileCard {...props} getLink={false} />
					<PlusInGameTry {...props} />
				</>
			)}
		</div>
	);
}
