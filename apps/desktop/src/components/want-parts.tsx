import { needLine } from "@hype/site/components/servers/interested/interested-model";
import { useInterested } from "@hype/site/components/servers/interested/use-interested";
import { WantButton } from "@hype/site/components/servers/interested/want-button";
import {
	PickButton,
	WantItems,
} from "@hype/site/components/servers/interested/want-list";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { siteQueries } from "../site/queries";

import "../site/site.css";

/** The website's list of who wants to play what, for Home's card. */
export function WantRows() {
	return (
		<QueryClientProvider client={siteQueries}>
			<WantItems look="card" />
		</QueryClientProvider>
	);
}

export function WantPick() {
	return (
		<QueryClientProvider client={siteQueries}>
			<PickButton />
		</QueryClientProvider>
	);
}

export interface RowWantProps {
	className: string;
	/** While titan.tf has not answered, or nobody can play there now. */
	fallback?: ReactNode;
	serverId: string;
}

function Row({ className, fallback = null, serverId }: RowWantProps) {
	const { data } = useInterested(`server:${serverId}`);
	return data?.available ? (
		<div className={className}>
			<WantButton look="row" state={data} />
			{data.count > 0 ? (
				<p className="text-muted-foreground text-xs tabular-nums">
					{needLine(data)}
				</p>
			) : null}
		</div>
	) : (
		fallback
	);
}

/** The same button on a quiet server's row (#1922). */
export function RowWant(props: RowWantProps) {
	return (
		<QueryClientProvider client={siteQueries}>
			<Row {...props} />
		</QueryClientProvider>
	);
}
