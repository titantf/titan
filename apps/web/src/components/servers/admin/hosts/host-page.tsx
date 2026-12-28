"use client";

import type { ServerHost } from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, PlugZapIcon, ServerOffIcon } from "lucide-react";
import Link from "next/link";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, StaffPage } from "@/components/admin/kit/surface";
import { Flag } from "@/components/core/flag";
import { SubNav } from "@/components/site/sub-nav";
import { ApiError } from "@/lib/api-client";

import { ConsoleLink } from "../console/console-link";
import { placeFlag, placeLine } from "../server-place";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { FileEditor } from "./file-editor";
import { HostBackups } from "./host-backups";
import { HostConsole } from "./host-console";
import { HostFiles } from "./host-files";
import { HOSTS_HREF, type HostPart, hostPartHref } from "./host-links";
import { hostListQuery, hostStatusQuery } from "./host-queries";
import { HostStatusPanel } from "./host-status";
import { hostState } from "./hosts-view";
import { StaleNote } from "./stale-note";

/** What the address of the page says. */
interface HostView {
	canAdmin: boolean;
	canRoot: boolean;
	part: HostPart;
	/** The folder or file of the files pages. */
	path: string;
}

/** Neither a game server nor a test server. */
const isUnknown = (error: unknown): boolean =>
	error instanceof ApiError && error.status === 404;

function BackToHosts() {
	return (
		<Button
			nativeButton={false}
			render={<Link href={HOSTS_HREF} />}
			variant="outline"
		>
			<ArrowLeftIcon data-icon="inline-start" />
			All servers
		</Button>
	);
}

function StatusArea({ canAdmin, id }: { canAdmin: boolean; id: string }) {
	const status = useQuery(hostStatusQuery(id));
	if (status.data) {
		return (
			<>
				<StaleNote read={status} />
				<HostStatusPanel canPower={canAdmin} status={status.data} />
			</>
		);
	}
	return status.error ? (
		<LoadError
			error={status.error}
			onRetry={() => status.refetch()}
			title="Could not reach this server's machine"
		/>
	) : (
		<SkeletonRows className="h-32 rounded-xl" count={1} />
	);
}

function Connected({
	canAdmin,
	canRoot,
	host,
	part,
	path,
}: HostView & { host: ServerHost }) {
	const canWrite = canAdmin && host.writes;
	const { id } = host;
	return (
		<>
			{/* An open file gets the room; its folder has the power buttons. */}
			{part === "edit" ? null : <StatusArea canAdmin={canAdmin} id={id} />}
			{canAdmin ? (
				<>
					<SubNav
						className="mb-0"
						items={[
							{
								active: part === "console",
								href: hostPartHref(id, "console"),
								title: "Console",
							},
							{
								active: part === "files" || part === "edit",
								href: hostPartHref(id, "files"),
								title: "Files",
							},
							{
								active: part === "backups",
								href: hostPartHref(id, "backups"),
								title: "Backups",
							},
						]}
						label="Server machine"
						scroll={false}
					/>
					{part === "console" ? (
						<HostConsole canSend={canWrite} id={id} />
					) : null}
					{part === "files" ? (
						<HostFiles canWrite={canWrite} dir={path} id={id} key={path} />
					) : null}
					{part === "edit" ? (
						<FileEditor canSave={canWrite} id={id} key={path} path={path} />
					) : null}
					{part === "backups" ? (
						<HostBackups canRoot={canRoot} canWrite={canWrite} id={id} />
					) : null}
				</>
			) : (
				<p className="text-muted-foreground text-sm">
					The console, files and backups are for admins.
				</p>
			)}
		</>
	);
}

/** One game server's machine: status for mods; console, files and backups for admins. */
export function HostPage({ id, ...view }: HostView & { id: string }) {
	const list = useQuery(hostListQuery);
	const listed = list.data?.items.find((item) => item.id === id);
	// A test server is not in the list: its own status says what it is.
	const unlisted = view.canAdmin && list.data !== undefined && !listed;
	const status = useQuery({ ...hostStatusQuery(id), enabled: unlisted });
	const host = listed ?? (unlisted ? status.data?.host : undefined);
	if (!host) {
		let body = <SkeletonRows className="h-24 rounded-xl" count={3} />;
		if (list.error) {
			body = (
				<LoadError
					error={list.error}
					onRetry={() => list.refetch()}
					title="Could not load the servers"
				/>
			);
		} else if (status.error && !isUnknown(status.error)) {
			body = (
				<LoadError
					error={status.error}
					onRetry={() => status.refetch()}
					title="Could not reach this server's machine"
				/>
			);
		} else if (list.data && !(unlisted && status.isPending)) {
			body = (
				<EmptyState icon={ServerOffIcon} title="No game server has this id" />
			);
		}
		return (
			<StaffPage actions={<BackToHosts />} title="Server machine">
				{body}
			</StaffPage>
		);
	}
	const state = hostState(host);
	return (
		<StaffPage
			actions={
				<>
					<ConsoleLink id={id} />
					<BackToHosts />
				</>
			}
			badge={
				<StatusPill dot tone={state.tone}>
					{state.label}
				</StatusPill>
			}
			description={placeLine(host)}
			title={
				<span className="inline-flex items-center gap-2 break-all">
					<Flag className="h-4 w-6" code={placeFlag(host)} />
					{host.name}
				</span>
			}
		>
			{host.problem ? (
				<EmptyState
					hint={host.problem}
					icon={PlugZapIcon}
					title="Not connected"
				/>
			) : (
				<Connected {...view} host={host} />
			)}
		</StaffPage>
	);
}
