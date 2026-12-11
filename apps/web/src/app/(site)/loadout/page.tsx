import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { ProfileLook } from "@/components/flair/profile-look";
import { LoadoutManager } from "@/components/inventory/loadout-manager";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { LoadoutSwitch } from "@/components/tf2/loadout-switch";
import {
	LoadoutBrowseTab,
	MyLoadoutsTab,
} from "@/components/tf2/loadouts/loadout-tabs";
import type { LoadoutView } from "@/components/tf2/loadouts/loadout-views";
import {
	LoadoutViews,
	MINE_HREF,
	parseLoadoutView,
} from "@/components/tf2/loadouts/loadout-views";
import { Tf2BuilderTab } from "@/components/tf2/tf2-builder-tab";
import { ValveNotice } from "@/components/tf2/valve-notice";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Your loadout: what you wear on the site and in game.",
	title: "Loadout",
};

/**
 * One view of the TF2 half. The builder and Browse need no account (a
 * loadout lives in its link, and public loadouts are public); My loadouts
 * is the viewer's own, so it asks for sign-in.
 */
async function tf2View(view: LoadoutView): Promise<ReactNode> {
	if (view === "browse") {
		return <LoadoutBrowseTab />;
	}
	if (view === "build") {
		return <Tf2BuilderTab />;
	}
	return (await getMe()) ? (
		<MyLoadoutsTab />
	) : (
		<SignInRequired callbackURL={MINE_HREF} title="Sign in to keep loadouts" />
	);
}

export default async function LoadoutPage({
	searchParams,
}: {
	searchParams: Promise<{
		tab?: string | string[];
		view?: string | string[];
	}>;
}) {
	const { tab, view } = await searchParams;
	if (tab === "tf2") {
		const at = parseLoadoutView(view);
		return (
			<PageContainer>
				<PageHeader actions={<LoadoutSwitch at="tf2" />} title="Loadout" />
				<LoadoutViews at={at} className="pb-4" />
				<Suspense>{await tf2View(at)}</Suspense>
				<ValveNotice />
			</PageContainer>
		);
	}
	const me = await getMe();
	return (
		<PageContainer>
			<PageHeader
				actions={<LoadoutSwitch at="titan" />}
				description="Everything you wear in one place. Site slots dress you on titan.tf and stay the same in every preset; in-game slots follow the preset (A–H) you pick."
				title="Loadout"
			/>
			{me ? (
				<LoadoutManager look={<ProfileLook />} />
			) : (
				<SignInRequired
					callbackURL="/loadout"
					description="Sign in to manage your look and your loadouts."
				/>
			)}
		</PageContainer>
	);
}
