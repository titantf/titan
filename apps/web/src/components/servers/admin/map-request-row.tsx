"use client";

import type {
	MapRequestStatus,
	MapRequestType,
	StaffMapRequest,
} from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import { ExternalLinkIcon } from "lucide-react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import type { Tone } from "@/components/admin/kit/status-pill";
import { StatusPill } from "@/components/admin/kit/status-pill";

import { STATUS_LABEL } from "./map-request-filters";

/** What staff can do to a request from its row. */
export type RequestAction = "accepted" | "rejected" | "done" | "open";

const TYPE_TONE: Record<MapRequestType, Tone> = {
	"Map Addition": "good",
	"Map Removal": "bad",
	"Map Update": "accent",
};

const STATUS_TONE: Record<MapRequestStatus, Tone> = {
	accepted: "good",
	done: "neutral",
	open: "wait",
	rejected: "bad",
};

/** "example.com/maps/123" for a long source URL. */
function shortLink(link: string): string {
	try {
		const url = new URL(link);
		return `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
	} catch {
		return link;
	}
}

function Actions({
	request,
	onAction,
}: {
	request: StaffMapRequest;
	onAction: (action: RequestAction) => void;
}) {
	// Every row has the same buttons: the accessible name says which request.
	const about = `the request for ${request.mapName}`;
	if (request.status === "open") {
		return (
			<>
				<Button
					aria-label={`Accept ${about}`}
					onClick={() => onAction("accepted")}
				>
					Accept
				</Button>
				<Button
					aria-label={`Reject ${about}`}
					onClick={() => onAction("rejected")}
					variant="destructive"
				>
					Reject
				</Button>
			</>
		);
	}
	return (
		<>
			{request.status === "accepted" ? (
				<Button
					aria-label={`Mark ${about} as done`}
					onClick={() => onAction("done")}
				>
					Mark done
				</Button>
			) : null}
			<Button
				aria-label={`Reopen ${about}`}
				onClick={() => onAction("open")}
				variant="outline"
			>
				Reopen
			</Button>
		</>
	);
}

/** One map request: what is asked, by whom, the decision so far and what to do next. */
export function MapRequestRow({
	request,
	onAction,
}: {
	request: StaffMapRequest;
	onAction: (action: RequestAction) => void;
}) {
	const reviewed = request.status !== "open" && request.reviewer;
	return (
		<li className="even:bg-tint flex flex-col gap-4 p-4 md:flex-row md:items-start md:gap-6 md:p-5">
			<div className="min-w-0 flex-1 space-y-2">
				<div className="flex flex-wrap items-center gap-2">
					<StatusPill tone={TYPE_TONE[request.type] ?? "neutral"}>
						{request.type}
					</StatusPill>
					<StatusPill dot tone={STATUS_TONE[request.status]}>
						{STATUS_LABEL[request.status]}
					</StatusPill>
				</div>
				<h2 className="text-lg leading-snug font-semibold break-all tabular-nums">
					{request.mapName}
				</h2>
				{request.link ? (
					<a
						className="text-brand-text flex max-w-full items-center gap-1.5 text-sm underline-offset-4 hover:underline"
						href={request.link}
						rel="noopener noreferrer nofollow"
						target="_blank"
					>
						<ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
						<span className="truncate">{shortLink(request.link)}</span>
						<span className="sr-only">(opens in a new tab)</span>
					</a>
				) : null}
				<p className="text-sm break-words whitespace-pre-line">
					{request.reason}
				</p>
				{reviewed ? (
					<div className="bg-tint space-y-1 rounded-lg p-3 text-sm">
						<div className="text-muted-foreground flex flex-wrap items-baseline gap-x-2">
							<span>
								{STATUS_LABEL[request.status]} by{" "}
								<span className="text-foreground font-medium">
									{request.reviewer?.name}
								</span>
							</span>
							<StaffTime date={request.reviewedAt} empty="" relative={false} />
						</div>
						{request.reviewNote ? (
							<p className="break-words whitespace-pre-line">
								<span className="text-muted-foreground">
									Note to the player:{" "}
								</span>
								{request.reviewNote}
							</p>
						) : (
							<p className="text-muted-foreground">No note to the player.</p>
						)}
					</div>
				) : null}
			</div>
			<div className="flex shrink-0 flex-col gap-3 md:w-60 md:items-end">
				<div className="flex items-center justify-between gap-3 md:flex-col md:items-end md:gap-1.5">
					{request.requester ? (
						<Person
							avatar={request.requester.avatar}
							id={request.requester.id}
							name={request.requester.name}
							sub={request.steamId}
						/>
					) : (
						<span className="text-muted-foreground text-sm tabular-nums">
							Deleted account, {request.steamId}
						</span>
					)}
					<StaffTime
						className="text-muted-foreground text-xs md:text-right"
						date={request.createdAt}
						empty="Unknown date"
					/>
				</div>
				<div className="flex flex-wrap gap-2">
					<Actions onAction={onAction} request={request} />
				</div>
			</div>
		</li>
	);
}
