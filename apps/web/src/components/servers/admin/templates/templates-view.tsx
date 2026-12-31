"use client";

import { byText } from "@hype/contracts/list-options";
import type {
	ServerTemplateList,
	ServerTemplateSummary,
	TemplateServer,
} from "@hype/contracts/staff-server-templates";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, LayersIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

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
import { ALL_SERVERS_HREF, serverHref, templateHref } from "../server-links";
import { PLACE_SORTS, placeText } from "../server-list-tools";
import { ServerPlaceName } from "../server-place-name";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { CreateTemplateDialog } from "./create-template-dialog";
import { GameModesPanel } from "./game-modes-panel";
import { templateContentLine } from "./template-assign";
import { serverPill } from "./template-draft";
import { templateListQuery } from "./template-queries";

const TEMPLATE_SORTS: readonly ListSort<ServerTemplateSummary>[] = [
	{ compare: byText((row) => row.name), label: "Name", value: "name" },
	{
		compare: (a, b) => byNewest(a.updatedAt, b.updatedAt),
		label: "Saved last",
		value: "saved",
	},
];

const SERVER_FILTERS: readonly ListFilter<TemplateServer>[] = [
	{
		label: "With a template",
		match: (s) => Boolean(s.templateId),
		value: "on",
	},
	{ label: "No template", match: (s) => !s.templateId, value: "off" },
];

function TemplateCard({
	template,
	data,
}: {
	template: ServerTemplateSummary;
	data: ServerTemplateList;
}) {
	const servers = data.servers.filter((s) => s.templateId === template.id);
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-xl bg-card p-4 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={templateHref(template.id)}
			>
				<div className="min-w-0 flex-1 space-y-1">
					<p className="break-words font-semibold">{template.name}</p>
					{template.description ? (
						<p className="line-clamp-2 text-muted-foreground text-sm">
							{template.description}
						</p>
					) : null}
					<p className="text-muted-foreground text-sm">
						{templateContentLine(template, data)}
					</p>
					<p className="text-muted-foreground text-sm tabular-nums">
						Version {template.revision}
						{template.updatedAt ? (
							<>
								, saved <RelativeTime date={template.updatedAt} />
							</>
						) : null}
					</p>
					{servers.length > 0 ? (
						<ul className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
							{servers.map((server) => {
								const pill = serverPill(server, template);
								return (
									<li
										className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm"
										key={server.id}
									>
										<span className="wrap-anywhere min-w-0">{server.name}</span>
										<StatusPill dot tone={pill.tone}>
											{pill.label}
										</StatusPill>
									</li>
								);
							})}
						</ul>
					) : null}
				</div>
				<StatusPill tone={servers.length > 0 ? "good" : "neutral"}>
					{servers.length > 0
						? `On ${countLabel(servers.length, "server")}`
						: "Not in use"}
				</StatusPill>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

function ServerRow({
	server,
	template,
}: {
	server: TemplateServer;
	template: ServerTemplateSummary | undefined;
}) {
	const pill = template ? serverPill(server, template) : null;
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5">
			<div className="min-w-0">
				<Link
					className="block rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={serverHref(server.id)}
				>
					<ServerPlaceName
						className="text-sm"
						note={server.enabled ? null : "switched off"}
						place={server}
					/>
				</Link>
				{template ? (
					<Link
						className="text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
						href={templateHref(template.id)}
					>
						{template.name}
					</Link>
				) : null}
			</div>
			<StatusPill tone={pill?.tone ?? "neutral"}>
				{pill?.label ?? "No template"}
			</StatusPill>
		</li>
	);
}

function ServersPanel({ data }: { data: ServerTemplateList }) {
	const templates = new Map(data.items.map((item) => [item.id, item]));
	const { shown, tools } = useListTools({
		filters: SERVER_FILTERS,
		prefix: "server-",
		rows: data.servers,
		sorts: PLACE_SORTS,
		textOf: (server) =>
			placeText(server, templates.get(server.templateId ?? "")?.name ?? ""),
	});
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				hint="Open a server to see what it runs and its exceptions. One without a template keeps its own map rotation."
				title="Servers"
			/>
			{data.servers.length > 0 ? (
				<>
					<div className="mt-3">
						<ListTools
							label="Search servers"
							placeholder="Name, address or country"
							tools={tools}
						/>
					</div>
					{shown.length === 0 ? (
						<NoListMatch noun="servers" tools={tools} />
					) : null}
					<ul className="mt-2">
						{shown.map((server) => (
							<ServerRow
								key={server.id}
								server={server}
								template={templates.get(server.templateId ?? "")}
							/>
						))}
					</ul>
				</>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					No game servers are registered.
				</p>
			)}
		</Panel>
	);
}

function AllServersCard() {
	return (
		<Link
			className="flex items-center gap-3 rounded-xl bg-card p-4 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
			href={ALL_SERVERS_HREF}
		>
			<div className="min-w-0 flex-1 space-y-1">
				<p className="font-semibold">All servers</p>
				<p className="text-muted-foreground text-sm">
					The plugins and settings every server starts from. Then come its
					template, the game mode of the map, its exceptions and the single map;
					a later one wins.
				</p>
			</div>
			<ChevronRightIcon
				aria-hidden
				className="size-4 shrink-0 text-muted-foreground"
			/>
		</Link>
	);
}

/** All servers, the templates, the game modes, and what each server loads. */
export function TemplatesView({ canEdit }: { canEdit: boolean }) {
	const list = useQuery(templateListQuery);
	const [creating, setCreating] = useState(false);
	const create = canEdit ? (
		<Button
			className="pointer-coarse:h-11 max-sm:h-11"
			onClick={() => setCreating(true)}
		>
			<PlusIcon data-icon="inline-start" />
			New template
		</Button>
	) : null;
	const { data } = list;
	const used = new Set(data?.servers.map((s) => s.templateId));
	const { shown, tools } = useListTools({
		filters: [
			{
				label: "In use",
				match: (t: ServerTemplateSummary) => used.has(t.id),
				value: "used",
			},
			{ label: "Not in use", match: (t) => !used.has(t.id), value: "unused" },
		],
		rows: data?.items,
		sorts: TEMPLATE_SORTS,
		textOf: (t) =>
			data
				? [t.name, t.description, templateContentLine(t, data)].join(" ")
				: t.name,
	});
	if (!data) {
		return list.error ? (
			<LoadError
				error={list.error}
				onRetry={() => list.refetch()}
				title="Could not load the templates"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={4} />
		);
	}
	return (
		<div className="space-y-5">
			<AllServersCard />
			{data.items.length > 0 ? (
				<>
					<PanelTitle
						actions={create}
						title={countLabel(data.items.length, "template")}
					/>
					<ListTools
						label="Search templates"
						placeholder="Name, note, pool or game mode"
						tools={tools}
					/>
					{shown.length === 0 ? (
						<NoListMatch noun="templates" tools={tools} />
					) : null}
					<ul aria-label="Templates" className="space-y-2">
						{shown.map((template) => (
							<TemplateCard data={data} key={template.id} template={template} />
						))}
					</ul>
				</>
			) : (
				<EmptyState
					action={create}
					hint={
						canEdit
							? "Put a map pool, missions, plugins, settings and game modes together, then pick the servers that load it."
							: "An admin makes the templates. Until then servers run what All servers has."
					}
					icon={LayersIcon}
					title="No server templates yet"
				/>
			)}
			<GameModesPanel canEdit={canEdit} data={data} />
			<ServersPanel data={data} />
			{canEdit ? (
				<CreateTemplateDialog onOpenChange={setCreating} open={creating} />
			) : null}
		</div>
	);
}
