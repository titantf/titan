// The contracts page header, shared by its two views: the contracts you hold
// (`/contracts`) and the quest pool (`/contracts?view=pool`). Its tabs also
// sit over the daily tasks (/dailies), the other way to earn by doing tasks.
import { buttonVariants } from "@hype/ui/components/button";
import { BookOpenIcon, BriefcaseIcon } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/site/page-header";
import { SubNav } from "@/components/site/sub-nav";

export type ContractsView = "hub" | "pool";

const DESCRIPTION: Record<ContractsView, string> = {
	hub: "Jobs, side contracts, class contracts, quests and challenge packs in one place. Everything you hold is tracked while you play; pin the ones you want first.",
	pool: "Every quest that can drop while you play: one every 3 hours, up to 5 at a time. Track, pin and report the ones you hold under Your contracts.",
};

/** The tabs: your contracts, the daily tasks and the quest pool. */
export function ContractsTabs({ view }: { view: ContractsView | "dailies" }) {
	return (
		<SubNav
			items={[
				{
					active: view === "hub",
					href: "/contracts",
					title: "Your contracts",
				},
				{ active: view === "dailies", href: "/dailies", title: "Daily tasks" },
				{
					active: view === "pool",
					href: "/contracts?view=pool",
					title: "Quest pool",
				},
			]}
			label="Contracts"
		/>
	);
}

export function ContractsHeader({ view }: { view: ContractsView }) {
	return (
		<>
			<ContractsTabs view={view} />
			<PageHeader
				actions={
					<>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/workshop/contracts"
						>
							<BriefcaseIcon /> Player jobs
						</Link>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/challenges/law-modules"
						>
							<BookOpenIcon /> LAW modules
						</Link>
					</>
				}
				description={DESCRIPTION[view]}
				title="Contracts"
			/>
		</>
	);
}
