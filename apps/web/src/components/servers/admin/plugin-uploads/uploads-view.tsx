"use client";

import type { PluginUploadSummary } from "@hype/contracts/staff-plugin-uploads";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, PuzzleIcon, UploadIcon } from "lucide-react";
import Link from "next/link";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import {
	byNewest,
	type ListFilter,
	type ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { isMoving, uploadPill, versionText } from "./upload-model";
import { NEW_UPLOAD_HREF, uploadHref, uploadsQuery } from "./upload-queries";

const FILTERS: readonly ListFilter<PluginUploadSummary>[] = [
	{
		label: "Failed",
		match: ({ counts, removed }) => !removed && counts.failed > 0,
		value: "failed",
	},
	{ label: "Waiting", match: isMoving, value: "waiting" },
	{ label: "Removed", match: ({ removed }) => removed, value: "removed" },
];

const SORTS: readonly ListSort<PluginUploadSummary>[] = [
	{
		compare: (a, b) => byNewest(a.updatedAt, b.updatedAt),
		label: "Changed last",
		value: "changed",
	},
	{
		compare: (a, b) => a.name.localeCompare(b.name),
		label: "Name",
		value: "name",
	},
];

const uploadText = ({ author, name, plugins }: PluginUploadSummary) =>
	[name, author, ...plugins].join(" ");

/** The button that starts an upload, for admins. */
export function UploadPluginButton() {
	return (
		<Button nativeButton={false} render={<Link href={NEW_UPLOAD_HREF} />}>
			<UploadIcon data-icon="inline-start" />
			Upload a plugin
		</Button>
	);
}

function UploadRow({ upload }: { upload: PluginUploadSummary }) {
	const pill = uploadPill(upload);
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={uploadHref(upload.id)}
			>
				<div className="min-w-0 flex-1">
					<p className="truncate font-medium text-sm">{upload.name}</p>
					<p className="mt-0.5 text-muted-foreground text-sm">
						<span className="inline-block first-letter:uppercase">
							{versionText(upload)}
						</span>
						{upload.author ? ` by ${upload.author}` : ""}
						{upload.sponsored ? " · from a sponsor" : ""} · changed{" "}
						<RelativeTime date={upload.updatedAt} />
					</p>
					<p className="truncate font-mono text-muted-foreground text-xs">
						{upload.plugins.join(", ") || "Only files, no plugin"}
					</p>
				</div>
				<StatusPill dot tone={pill.tone}>
					{pill.label}
				</StatusPill>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

/** Every plugin admins uploaded, with how it stands on its servers. */
export function UploadsView({ canAdmin }: { canAdmin: boolean }) {
	const uploads = useQuery(uploadsQuery);
	const { data } = uploads;
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: data?.items,
		sorts: SORTS,
		textOf: uploadText,
	});
	if (!data) {
		return uploads.error ? (
			<LoadError
				error={uploads.error}
				onRetry={() => uploads.refetch()}
				title="Could not load the uploaded plugins"
			/>
		) : (
			<SkeletonRows className="h-16 rounded-xl" count={3} />
		);
	}
	if (data.items.length === 0) {
		return (
			<EmptyState
				hint={
					canAdmin
						? "Drop a plugin, alone or with its gamedata, phrases and configs, or only those files, and pick the servers."
						: "Admins upload plugins here and pick the servers they go to."
				}
				icon={PuzzleIcon}
				title="No plugin was uploaded yet"
			/>
		);
	}
	return (
		<Panel aria-label="Uploaded plugins">
			<PanelTitle
				hint="Titan's own plugins are not here: releases update those."
				title={countLabel(data.items.length, "uploaded plugin")}
			/>
			<div className="mt-3">
				<ListTools
					label="Search uploaded plugins"
					placeholder="Name, author or file"
					tools={tools}
				/>
			</div>
			{shown.length === 0 ? (
				<NoListMatch noun="uploaded plugins" tools={tools} />
			) : null}
			<ul className="mt-2">
				{shown.map((upload) => (
					<UploadRow key={upload.id} upload={upload} />
				))}
			</ul>
		</Panel>
	);
}
