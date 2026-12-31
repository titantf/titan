import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { SectionCount } from "@/components/site/section-count";
import { SubNav } from "@/components/site/sub-nav";
import { VOTES_PAGES } from "@/config/workshop-pages";

/** The board and your own votes, a page each. */
export function VotesTabs() {
	return (
		<SubNav
			items={[VOTES_PAGES.all, VOTES_PAGES.mine].map(({ path, tab }) => ({
				exact: true,
				href: path,
				title:
					path === VOTES_PAGES.all.path ? (
						<>
							{tab}
							<SectionCount sections={["votes"]} />
						</>
					) : (
						tab
					),
			}))}
			label="Votes"
		/>
	);
}

/** The main action of both pages, in their PageHeader. */
export function NewVoteLink() {
	return (
		<Link className={cn(buttonVariants())} href="/forum/votes/new">
			<PlusIcon />
			New vote
		</Link>
	);
}
