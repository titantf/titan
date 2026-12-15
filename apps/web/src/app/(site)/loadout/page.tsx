import type { WardrobeResponse } from "@hype/contracts/wardrobe";
import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";

import { ProfileLook } from "@/components/flair/profile-look";
import { LoadoutManager } from "@/components/inventory/loadout-manager";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { LoadoutSwitch } from "@/components/tf2/loadout-switch";
import {
	LoadoutBrowseTab,
	MyLoadoutsTab,
} from "@/components/tf2/loadouts/loadout-tabs";
import {
	type LoadoutView,
	LoadoutViews,
	MINE_HREF,
	parseLoadoutView,
} from "@/components/tf2/loadouts/loadout-views";
import { Tf2BuilderTab } from "@/components/tf2/tf2-builder-tab";
import { ValveNotice } from "@/components/tf2/valve-notice";
import { WardrobeView } from "@/components/wardrobe/wardrobe-view";
import { ENV } from "@/env";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Your loadout: what you wear on the site and in game, and the stances, taunts, avatars and unusual effects you earn by playing.",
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
	if (tab === "cosmetics") {
		// The catalogue, what the viewer owns and their goal. While the
		// `wardrobe` flag is off the API answers 404, and so does this part.
		const initial = await apiGetForPage<WardrobeResponse>("/api/wardrobe");
		// The live 3D figures need the converted models, which exist only where
		// TF2_ASSETS_DIR points at them (development); everywhere else the tiles
		// keep their pictures and three.js is never loaded.
		return (
			<PageContainer>
				<PageHeader
					actions={<LoadoutSwitch at="cosmetics" />}
					title="Loadout"
				/>
				<WardrobeView initial={initial} live3d={Boolean(ENV.TF2_ASSETS_DIR)} />
			</PageContainer>
		);
	}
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
