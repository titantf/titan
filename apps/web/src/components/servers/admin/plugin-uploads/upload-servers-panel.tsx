"use client";

import type {
	PluginUploadDetail,
	PluginUploadServer,
} from "@hype/contracts/staff-plugin-uploads";
import { Button } from "@hype/ui/components/button";
import { RotateCwIcon } from "lucide-react";
import Link from "next/link";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { pluginsHref } from "../plugins/plugin-queries";
import { ServerPlaceName } from "../server-place-name";
import { runsText, serverPill, versionText } from "./upload-model";

function ServerRow({
	busy,
	canAdmin,
	nameOf,
	onRetry,
	server,
}: {
	busy: boolean;
	canAdmin: boolean;
	nameOf: (number: number) => string;
	onRetry: () => void;
	server: PluginUploadServer;
}) {
	const pill = serverPill(server.state);
	return (
		<li className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3">
			<div className="min-w-0 flex-1 basis-60 space-y-1">
				<Link
					className="block rounded-sm text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={pluginsHref(server.id)}
				>
					<ServerPlaceName place={server} />
				</Link>
				<p className="text-sm">
					{server.state === "removing"
						? "Comes off at the next map change"
						: runsText(server, nameOf)}
				</p>
				{server.message ? (
					<p
						className={
							server.state === "failed"
								? "break-words text-destructive text-sm"
								: "break-words text-muted-foreground text-sm"
						}
					>
						{server.message}
					</p>
				) : null}
				{server.wentBack && server.wants !== null ? (
					<p className="text-sm">
						It went back to {nameOf(server.wants)} on its own.
					</p>
				) : null}
				<p className="text-muted-foreground text-xs">
					{server.seenAt ? (
						<>
							Server last looked <RelativeTime date={server.seenAt} />
						</>
					) : (
						"This server has not asked for its uploads yet"
					)}
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-2">
				{canAdmin && server.state === "failed" ? (
					<Button busy={busy} onClick={onRetry} size="sm" variant="outline">
						<RotateCwIcon data-icon="inline-start" />
						Try again
					</Button>
				) : null}
				<StatusPill dot tone={pill.tone}>
					{pill.label}
				</StatusPill>
			</div>
		</li>
	);
}

/** The result on every server: loaded, failed and why, or waiting. */
export function UploadServersPanel({
	busy,
	canAdmin,
	onRetry,
	upload,
}: {
	busy: boolean;
	canAdmin: boolean;
	onRetry: (serverId: string) => void;
	upload: PluginUploadDetail;
}) {
	const versions = new Map(
		upload.versions.map((version) => [version.number, versionText(version)])
	);
	const nameOf = (number: number) => versions.get(number) ?? `upload ${number}`;
	const { servers } = upload;
	return (
		<Panel aria-label="Result per server">
			<PanelTitle
				hint={
					servers.length > 0
						? "A server fetches its files within a minute or two and loads them at its next map change."
						: undefined
				}
				title={
					servers.length > 0
						? `On ${countLabel(servers.length, "server")}`
						: "On no server"
				}
			/>
			{servers.length > 0 ? (
				<ul className="mt-2">
					{servers.map((server) => (
						<ServerRow
							busy={busy}
							canAdmin={canAdmin}
							key={server.id}
							nameOf={nameOf}
							onRetry={() => onRetry(server.id)}
							server={server}
						/>
					))}
				</ul>
			) : (
				<p className="mt-2 text-muted-foreground text-sm">
					{upload.removed
						? "Its files are off every server. One that had it loaded lets go of it at its next map change. Put it back to run it again."
						: "Pick servers, a template or a game mode under Where it runs."}
				</p>
			)}
		</Panel>
	);
}
