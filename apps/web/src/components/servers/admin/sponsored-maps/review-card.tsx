"use client";

import type { SponsoredMapReview } from "@hype/contracts/sponsored-map-uploads";
import type { MapAddFile, MapAddPlaces } from "@hype/contracts/staff-map-adds";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { RelativeTime } from "@/components/site/relative-time";
import { formatBytes } from "@/lib/format";

import { NO_PLACES } from "../map-adds/places";
import { PlacesField } from "../map-adds/places-field";
import { ServerPlaceName } from "../server-place-name";
import { reviewFileHref, useApproveMap, useRefuseMap } from "./review-queries";

const BUTTON = "h-11 px-4 md:h-9";

const STATE: Record<
	SponsoredMapReview["state"],
	{ label: string; tone: Tone }
> = {
	approved: { label: "Approved", tone: "good" },
	checking: { label: "Checking the files", tone: "accent" },
	expired: { label: "Expired", tone: "neutral" },
	refused: { label: "Refused", tone: "bad" },
	uploading: { label: "Uploading", tone: "neutral" },
	waiting: { label: "Waiting", tone: "wait" },
};

function ReviewFile({
	canDownload,
	file: { name, size },
	id,
}: {
	canDownload: boolean;
	file: MapAddFile;
	id: string;
}) {
	// Without the size: the server may ask "confirm it's you" first.
	const file = { href: reviewFileHref(id, name), name };
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span className="min-w-0 break-all text-sm">{name}</span>
			<span className="text-muted-foreground text-xs tabular-nums">
				{formatBytes(size)}
			</span>
			{canDownload ? (
				<>
					<Button
						aria-label={`Download ${name}`}
						className={BUTTON}
						nativeButton={false}
						onClick={fileClick(file)}
						render={<a download={name} href={file.href} />}
						variant="ghost"
					>
						<DownloadIcon />
						Download
					</Button>
					<DownloadStatus file={file} />
				</>
			) : null}
		</li>
	);
}

/** Where the map goes besides the sponsor's own server, which always gets it. */
function ApproveForm({
	item,
	onClose,
	serverId,
}: {
	item: SponsoredMapReview;
	onClose: () => void;
	serverId: string;
}) {
	const approve = useApproveMap(item);
	const [picked, setPicked] = useState<MapAddPlaces>(NO_PLACES);
	const others = picked.serverIds.filter((id) => id !== serverId);
	return (
		<div className="space-y-3">
			<div>
				<h4 className="font-semibold text-sm">Where it goes</h4>
				<p className="text-muted-foreground text-sm">
					The sponsor's server always gets it. It joins the rotation there only
					through a map pool the server plays.
				</p>
			</div>
			<PlacesField
				onChange={setPicked}
				places={{ ...picked, serverIds: [serverId, ...others] }}
			/>
			<div className="flex flex-wrap gap-2">
				<Button
					busy={approve.isPending}
					className={BUTTON}
					onClick={() => approve.mutate({ ...picked, serverIds: others })}
					type="button"
				>
					Approve and add
				</Button>
				<Button
					className={BUTTON}
					disabled={approve.isPending}
					onClick={onClose}
					type="button"
					variant="outline"
				>
					Cancel
				</Button>
			</div>
		</div>
	);
}

function Decide({ item }: { item: SponsoredMapReview }) {
	const refuse = useRefuseMap(item);
	const [approving, setApproving] = useState(false);
	const { map, server, state } = item;
	if (approving && server && state === "waiting") {
		return (
			<ApproveForm
				item={item}
				onClose={() => setApproving(false)}
				serverId={server.id}
			/>
		);
	}
	return (
		<div className="flex flex-wrap gap-2">
			{server && state === "waiting" ? (
				<Button
					aria-label={`Approve ${map}`}
					className={BUTTON}
					disabled={refuse.isPending}
					onClick={() => setApproving(true)}
					type="button"
				>
					Approve
				</Button>
			) : null}
			<ReasonDialog
				confirmLabel="Refuse"
				description="The sponsor reads your reason. The uploaded files are deleted."
				destructive
				onConfirm={(reason) => refuse.mutateAsync({ reason })}
				title={`Refuse ${map}?`}
				trigger={
					<Button
						aria-label={`Refuse ${map}`}
						busy={refuse.isPending}
						className={BUTTON}
						type="button"
						variant="outline"
					/>
				}
			>
				Refuse
			</ReasonDialog>
		</div>
	);
}

/** One map of a sponsor: who sent it for which server, its files, the answer. */
export function ReviewCard({
	canEdit,
	item,
}: {
	canEdit: boolean;
	item: SponsoredMapReview;
}) {
	const { decidedAt, decidedBy, files, id, map, reason, server, uploadedBy } =
		item;
	const state = STATE[item.state];
	const open = item.state === "waiting" || item.state === "checking";
	return (
		<li className="space-y-3 rounded-lg bg-tint px-3 py-3">
			<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
				<div className="min-w-0 flex-1 basis-48">
					<h3 className="break-all font-semibold text-sm">{map}</h3>
					<p className="break-words text-muted-foreground text-sm">
						{uploadedBy.name}, {uploadedBy.role}
						{item.submittedAt ? (
							<>
								, <RelativeTime date={item.submittedAt} />
							</>
						) : null}
					</p>
				</div>
				<StatusPill tone={state.tone}>{state.label}</StatusPill>
			</div>
			{server ? (
				<ServerPlaceName className="text-sm" place={server} />
			) : (
				<p className="text-muted-foreground text-sm">
					The server is no longer in the list.
				</p>
			)}
			{open ? (
				<ul aria-label={`Files of ${map}`} className="space-y-1">
					{files.map((file) => (
						<ReviewFile
							canDownload={canEdit && item.state === "waiting"}
							file={file}
							id={id}
							key={file.name}
						/>
					))}
				</ul>
			) : (
				<p className="break-words text-sm">
					{decidedBy || "The file check"}
					{decidedAt ? (
						<>
							, <RelativeTime date={decidedAt} />
						</>
					) : null}
					{reason ? `: ${reason}` : ""}
				</p>
			)}
			{open && canEdit ? <Decide item={item} /> : null}
		</li>
	);
}
