"use client";

import { adminServerAnchor } from "@hype/contracts/admin-search";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { TableCell, TableRow } from "@hype/ui/components/table";
import {
	KeyRoundIcon,
	PencilIcon,
	ShieldOffIcon,
	SlidersHorizontalIcon,
	TerminalIcon,
	Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { consoleHref } from "./console/console-queries";
import type { RegistryServer } from "./registry-list";
import { serverHref } from "./server-links";
import { ServerPlaceName } from "./server-place-name";
import { SponsorActions, SponsorCell } from "./sponsor-dialog";

interface RegistryRowProps {
	onDelete: () => void;
	onEdit: () => void;
	/** A new plugin token; `revoke` stops the old one at once. */
	onToken: (revoke: boolean) => void;
	removing: boolean;
	/** Root also sets the sponsor, opens the sponsor's page and deletes. */
	root: boolean;
	rotating: boolean;
	server: RegistryServer;
}

/** One server of the registry, with its buttons at the end. */
export function RegistryRow(props: RegistryRowProps) {
	const { server } = props;
	return (
		<TableRow
			className="max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:px-2 max-lg:py-1"
			id={adminServerAnchor(server.id)}
		>
			<TableCell className="font-mono text-xs lg:pl-4">
				{server.label}
			</TableCell>
			<TableCell className="max-w-72 text-sm max-lg:min-w-0 max-lg:flex-1 max-lg:basis-48 max-sm:basis-2/3">
				<Link
					className="block rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={serverHref(server.id)}
				>
					<ServerPlaceName place={server.place} />
				</Link>
			</TableCell>
			<TableCell className="text-xs">{server.place.region}</TableCell>
			<TableCell>
				<ServerTags server={server} />
			</TableCell>
			<TableCell className={server.sponsor ? "" : "max-lg:hidden"}>
				<SponsorCell sponsor={server.sponsor} />
			</TableCell>
			<TableCell className="text-muted-foreground text-xs">
				{server.lastHeartbeatAt ? (
					<RelativeTime date={server.lastHeartbeatAt} />
				) : (
					"Never"
				)}
			</TableCell>
			<TableCell className="max-lg:ml-auto lg:pr-4">
				<RowActions {...props} />
			</TableCell>
		</TableRow>
	);
}

/** What sets the server apart, in words: a hidden one is not greyed out. */
function ServerTags({ server }: { server: RegistryServer }) {
	return (
		<div className="flex flex-wrap gap-1">
			{server.enabled ? null : <Badge variant="secondary">hidden</Badge>}
			{server.featured ? <Badge variant="secondary">featured</Badge> : null}
			{server.tags.map((t) => (
				<Badge key={t} variant="outline">
					{t}
				</Badge>
			))}
			{server.hasToken ? null : <Badge variant="destructive">no token</Badge>}
		</div>
	);
}

/**
 * The icon buttons of a row. Each name and question says which server it is
 * for: without the row in sight, "Delete" alone could be any of them.
 */
function RowActions({
	onDelete,
	onEdit,
	onToken,
	removing,
	root,
	rotating,
	server,
}: RegistryRowProps) {
	const name = `${server.label} ${server.place.name}`;
	return (
		<div className="flex justify-end pointer-coarse:flex-wrap gap-1 max-lg:flex-wrap max-sm:gap-0">
			<Button
				aria-label={`Live console of ${name}`}
				className="pointer-coarse:size-11 max-sm:size-11"
				nativeButton={false}
				render={<Link href={consoleHref(server)} />}
				size="icon-xs"
				variant="ghost"
			>
				<TerminalIcon />
			</Button>
			<Button
				aria-label={`Edit ${name}`}
				className="pointer-coarse:size-11 max-sm:size-11"
				onClick={onEdit}
				size="icon-xs"
				variant="ghost"
			>
				<PencilIcon />
			</Button>
			<ConfirmButton
				busy={rotating}
				className="pointer-coarse:size-11 max-sm:size-11"
				description="The old token keeps working for 15 minutes, so the server can be redeployed without errors."
				label={`Rotate the plugin token of ${name}`}
				onConfirm={() => onToken(false)}
				size="icon-xs"
				title={`Issue a new plugin token for ${name}?`}
				variant="ghost"
			>
				<KeyRoundIcon />
			</ConfirmButton>
			<ConfirmButton
				busy={rotating}
				className="pointer-coarse:size-11 max-sm:size-11"
				confirmLabel="Revoke"
				description="Token compromised: the old token stops working immediately, and the server is offline until it runs with the new one."
				destructive
				label={`Revoke the plugin token of ${name} now`}
				onConfirm={() => onToken(true)}
				size="icon-xs"
				title={`Revoke the plugin token of ${name} now?`}
				variant="ghost"
			>
				<ShieldOffIcon />
			</ConfirmButton>
			{root ? (
				<>
					{server.sponsor && server.enabled ? (
						<Button
							aria-label={`Management page of ${name}`}
							className="pointer-coarse:size-11 max-sm:size-11"
							nativeButton={false}
							render={<Link href={`/servers/sponsored/manage/${server.id}`} />}
							size="icon-xs"
							variant="ghost"
						>
							<SlidersHorizontalIcon />
						</Button>
					) : null}
					<SponsorActions name={name} server={server} />
					<ConfirmButton
						busy={removing}
						className="pointer-coarse:size-11 max-sm:size-11"
						confirmLabel="Delete"
						destructive
						label={`Delete ${name}`}
						onConfirm={onDelete}
						size="icon-xs"
						title={`Delete ${server.address}?`}
						variant="ghost"
					>
						<Trash2Icon />
					</ConfirmButton>
				</>
			) : null}
		</div>
	);
}
