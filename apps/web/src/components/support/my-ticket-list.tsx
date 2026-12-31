"use client";

import type { PageResult } from "@hype/contracts/pagination";
import { searchWords } from "@hype/contracts/search-words";
import type { TicketListItem } from "@hype/contracts/support";

import { InfiniteEnd } from "@/components/site/infinite-list";
import { useEndless } from "@/components/site/use-endless";
import { listHref } from "@/lib/search-query";

import { requestPath } from "./request-path";
import { MY_TICKETS_KEY } from "./ticket-lists";
import { TicketTable } from "./ticket-table";

/**
 * The viewer's own requests on /tickets (#873, #1629): the server renders the first
 * page, the next pages load as the list end nears the screen. The search
 * stays in the address, the page number does not. The browser's requests
 * carry the sign-in cookie, like the server's did.
 */
export function MyTicketList({
	first,
	limit,
	q,
}: {
	first: PageResult<TicketListItem>;
	limit: number;
	/** The search, trimmed; undefined when not searching. */
	q: string | undefined;
}) {
	const { items, lastPage, list } = useEndless<TicketListItem>({
		first,
		key: (t) => t.id,
		path: "/api/support/tickets",
		query: { limit, q },
		queryKey: MY_TICKETS_KEY,
	});
	// A real link to the next page, so "Load more" works before the script.
	const next =
		lastPage && lastPage.page < lastPage.pages
			? listHref("/tickets", { page: lastPage.page + 1, q })
			: undefined;
	return (
		<div>
			<TicketTable
				hrefFor={requestPath}
				items={items}
				words={searchWords(q ?? "")}
			/>
			<InfiniteEnd
				count={items.length}
				nextHref={next}
				noun="requests"
				query={list}
				skeletonClassName="h-14 rounded-lg"
			/>
		</div>
	);
}
