"use client";

import {
	SPONSORED_PLUGIN_SOURCE_NOTE,
	type SponsoredPluginFile,
	type SponsoredPluginReview,
	type SponsoredPluginState,
} from "@hype/contracts/sponsored-plugin-uploads";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import Link from "next/link";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { RelativeTime } from "@/components/site/relative-time";
import { formatBytes } from "@/lib/format";

import { uploadHref } from "../plugin-uploads/upload-queries";
import { ServerPlaceName } from "../server-place-name";
import {
	pluginFileHref,
	useApprovePlugin,
	useRefusePlugin,
} from "./review-queries";
import { SourceReader } from "./source-reader";

const BUTTON = "h-11 px-4 md:h-9";

const STATE: Record<SponsoredPluginState, { label: string; tone: Tone }> = {
	approved: { label: "Approved", tone: "good" },
	refused: { label: "Refused", tone: "bad" },
	waiting: { label: "Waiting", tone: "wait" },
};

function ReviewFile({
	canDownload,
	file: { kind, name, path, size },
	id,
	index,
}: {
	canDownload: boolean;
	file: SponsoredPluginFile;
	id: string;
	index: number;
}) {
	// Without the size: the server may ask "confirm it's you" first.
	const file = {
		href: pluginFileHref(id, index),
		name: name.slice(name.lastIndexOf("/") + 1),
	};
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span className="min-w-0 break-all font-mono text-sm">
				{path ?? name}
			</span>
			<span className="text-muted-foreground text-xs tabular-nums">
				{formatBytes(size)}
			</span>
			{kind === "source" ? (
				<SourceReader className={BUTTON} id={id} index={index} name={name} />
			) : null}
			{canDownload ? (
				<>
					<Button
						aria-label={`Download ${name}`}
						className={BUTTON}
						nativeButton={false}
						onClick={fileClick(file)}
						render={<a download={file.name} href={file.href} />}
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

/** What each .smx says about itself. */
function PluginLines({ plugins }: Pick<SponsoredPluginReview, "plugins">) {
	return (
		<ul aria-label="Plugins in it" className="space-y-1">
			{plugins.map(({ author, description, file, name, version }) => (
				<li className="break-words text-sm" key={file}>
					<span className="font-mono">{file}</span>: {name || "no name"}
					{version ? ` ${version}` : ""}
					{author ? ` by ${author}` : ""}
					{description ? (
						<span className="text-muted-foreground"> {description}</span>
					) : null}
				</li>
			))}
		</ul>
	);
}

function Decide({ item }: { item: SponsoredPluginReview }) {
	const approve = useApprovePlugin(item);
	const refuse = useRefusePlugin(item);
	const { name, server } = item;
	return (
		<div className="flex flex-wrap gap-2">
			{server ? (
				<ConfirmButton
					busy={approve.isPending}
					className={BUTTON}
					confirmLabel="Approve"
					description={`It goes to ${server.name} only and loads there at a map change. A plugin can do anything on that server, so read all of the source first. ${SPONSORED_PLUGIN_SOURCE_NOTE}`}
					disabled={refuse.isPending}
					label={`Approve ${name}`}
					onConfirm={() => approve.mutate(undefined)}
					title={`Approve ${name}?`}
					variant="default"
				>
					Approve
				</ConfirmButton>
			) : null}
			<ReasonDialog
				confirmLabel="Refuse"
				description="The sponsor reads your reason. The uploaded files are deleted."
				destructive
				onConfirm={(reason) => refuse.mutateAsync({ reason })}
				title={`Refuse ${name}?`}
				trigger={
					<Button
						aria-label={`Refuse ${name}`}
						busy={refuse.isPending}
						className={BUTTON}
						disabled={approve.isPending}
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

/** Who decided and why, with the way to the plugin it became. */
function Decided({ item }: { item: SponsoredPluginReview }) {
	const { decidedAt, decidedBy, reason, uploadId } = item;
	return (
		<>
			<p className="break-words text-sm">
				{decidedBy}
				{decidedAt ? (
					<>
						, <RelativeTime date={decidedAt} />
					</>
				) : null}
				{reason ? `: ${reason}` : ""}
			</p>
			{uploadId ? (
				<Button
					className={BUTTON}
					nativeButton={false}
					render={<Link href={uploadHref(uploadId)} />}
					variant="outline"
				>
					How it runs
				</Button>
			) : null}
		</>
	);
}

/** One plugin of a sponsor: its server, files and source, and the answer. */
export function PluginReviewCard({
	canEdit,
	item,
}: {
	canEdit: boolean;
	item: SponsoredPluginReview;
}) {
	const { files, id, name, plugins, server, uploadedBy, version, warnings } =
		item;
	const state = STATE[item.state];
	const waiting = item.state === "waiting";
	return (
		<li className="space-y-3 rounded-lg bg-tint px-3 py-3">
			<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
				<div className="min-w-0 flex-1 basis-48">
					<h3 className="break-words font-semibold text-sm">
						{name}
						{version ? ` ${version}` : ""}
					</h3>
					<p className="break-words text-muted-foreground text-sm">
						{uploadedBy.name}, {uploadedBy.role},{" "}
						<RelativeTime date={item.createdAt} />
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
			{waiting ? <PluginLines plugins={plugins} /> : null}
			{waiting && warnings.length > 0 ? (
				<ul aria-label="To look at" className="space-y-1">
					{warnings.map((warning) => (
						<li className="break-words text-sm text-warning" key={warning}>
							{warning}
						</li>
					))}
				</ul>
			) : null}
			{/* The files of a refused plugin are deleted. */}
			{item.state === "refused" ? null : (
				<ul aria-label={`Files of ${name}`} className="space-y-1">
					{files.map((file, index) => (
						<ReviewFile
							canDownload={canEdit}
							file={file}
							id={id}
							index={index}
							key={file.name}
						/>
					))}
				</ul>
			)}
			{waiting ? null : <Decided item={item} />}
			{waiting && canEdit ? <Decide item={item} /> : null}
		</li>
	);
}
