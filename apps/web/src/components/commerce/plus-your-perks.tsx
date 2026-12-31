"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { CreditCardIcon, SlidersHorizontalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { SettingsSkeleton } from "@/components/core/setting-controls";
import { PLUS_PAGES, type PlusTab } from "@/config/plus-pages";
import { usePageTab } from "@/hooks/use-page-tab";

// The settings and the in-game preview load only for members.
const PlusSettings = dynamic(
	() =>
		import("@/components/loadout/plus-settings").then((m) => m.PlusSettings),
	{ loading: () => <SettingsSkeleton rows={3} /> }
);

/**
 * The member tab, from the address: /plus/perks or /plus/plan; bare /plus is
 * Your perks. The header's Personalize button selects it too.
 */
export function usePlusTab() {
	const [page, select] = usePageTab(PLUS_PAGES, "main");
	const tab: PlusTab = page === "plan" ? "plan" : "perks";
	return [tab, select] as const;
}

/** With Titan+: Your perks (every Titan+ setting) and the plan page. */
export function PlusMemberTabs({
	onSelect,
	plan,
	tab,
}: {
	onSelect: (tab: PlusTab) => void;
	plan: ReactNode;
	tab: PlusTab;
}) {
	return (
		<Tabs onValueChange={(value) => onSelect(value as PlusTab)} value={tab}>
			<TabsScroller className="mb-4">
				<TabsList variant="line">
					<TabsTrigger value="perks">
						<SlidersHorizontalIcon />
						Your perks
					</TabsTrigger>
					<TabsTrigger value="plan">
						<CreditCardIcon />
						Plan and billing
					</TabsTrigger>
				</TabsList>
			</TabsScroller>
			{/* The panel keeps its own id: its tab points at that one. */}
			<TabsContent value="perks">
				<div id="perks">
					<PlusSettings returnTo={PLUS_PAGES.perks.path} />
				</div>
			</TabsContent>
			<TabsContent value="plan">{plan}</TabsContent>
		</Tabs>
	);
}
