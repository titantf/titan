"use client";

import { useQuery } from "@tanstack/react-query";
import { GlobeIcon, HeadphonesIcon, ServerIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ZoneText } from "@/components/core/zone-text";
import type { BrowserResponse } from "@/components/servers/types";
import { serverHref, serverName } from "@/components/servers/utils";
import { api } from "@/lib/api-client";
import { serverBrowserKey } from "@/lib/live/query-keys";

import { DateTile } from "./date-tile";
import { EventActions } from "./event-card";
import type { EventDetail, EventItem } from "./types";
import { whenLines } from "./utils";

const DISCORD_RE = /^https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.(?:gg|com)\//i;
const WWW_RE = /^www\./;

function Row({
	tile,
	title,
	detail,
	action,
}: {
	tile: ReactNode;
	title: ReactNode;
	detail: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="flex items-center gap-3">
			{tile}
			<div className="min-w-0 flex-1">
				<p className="truncate font-semibold leading-tight">{title}</p>
				<p className="text-muted-foreground text-sm">{detail}</p>
			</div>
			{action ? <div className="shrink-0">{action}</div> : null}
		</div>
	);
}

const iconTile = (icon: ReactNode) => (
	<span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-5">
		{icon}
	</span>
);

/** The day and the hours, in the viewer's zone; an all-day event has its own. */
export function WhenRow({ event }: { event: EventItem }) {
	return (
		<Row
			detail={<ZoneText>{() => whenLines(event).hours}</ZoneText>}
			tile={<DateTile allDay={event.allDay} at={event.startAt} />}
			title={<ZoneText>{() => whenLines(event).day}</ZoneText>}
		/>
	);
}

function ServerRow({
	event,
	status,
}: {
	event: EventItem;
	status: EventDetail["server"];
}) {
	const ip = event.serverIp;
	const { data } = useQuery({
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		staleTime: 60_000,
	});
	const server = data?.servers.find((s) => s.address === ip);
	const facts = status?.online
		? [status.map, `${status.players}/${status.slots} playing`, ip].filter(
				Boolean
			)
		: [status ? "Offline" : null, ip].filter(Boolean);
	return (
		<Row
			action={<EventActions event={event} />}
			detail={facts.join(" · ")}
			tile={iconTile(<ServerIcon />)}
			title={
				server ? (
					<Link
						className="hover:underline"
						href={serverHref(server) as Route}
						prefetch={false}
					>
						{serverName(server)}
					</Link>
				) : (
					"Titan game server"
				)
			}
		/>
	);
}

const hostOf = (link: string) => {
	try {
		return new URL(link).host.replace(WWW_RE, "");
	} catch {
		return link;
	}
};

/** Where it happens: the game server (with Connect) or its link (Discord). */
export function WhereRow({
	event,
	server,
}: {
	event: EventItem;
	server: EventDetail["server"];
}) {
	if (event.serverIp) {
		return <ServerRow event={event} status={server} />;
	}
	if (!event.link) {
		return null;
	}
	const discord = DISCORD_RE.test(event.link);
	return (
		<Row
			action={<EventActions event={event} />}
			detail={hostOf(event.link)}
			tile={iconTile(discord ? <HeadphonesIcon /> : <GlobeIcon />)}
			title={discord ? "On Discord" : "Online"}
		/>
	);
}
