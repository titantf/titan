"use client";

import {
	GUILD_LINK_DAYS,
	GUILD_LINK_USES,
	GUILD_MAX_OPEN_LINKS,
	type GuildLink,
	type GuildLinks,
} from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { RelativeTime } from "@/components/site/relative-time";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useGuildAction } from "./use-guild-action";

const NO_LIMIT = "none";

const DAY_OPTIONS = GUILD_LINK_DAYS.map((days) => ({
	label: days === 1 ? "1 day" : `${days} days`,
	value: String(days),
}));

const USE_OPTIONS = GUILD_LINK_USES.map((uses) => {
	if (uses === null) {
		return { label: "No limit", value: NO_LIMIT };
	}
	return {
		label: uses === 1 ? "1 player" : `${uses} players`,
		value: String(uses),
	};
});

const linksPath = (tag: string) =>
	`/api/guilds/${encodeURIComponent(tag)}/links`;

function usesText({ maxUses, uses }: GuildLink): string {
	if (maxUses === null) {
		return uses === 1 ? "1 player joined" : `${uses} players joined`;
	}
	return `${uses} of ${maxUses} used`;
}

function LinkRow({ link, tag }: { link: GuildLink; tag: string }) {
	const { copied, copy } = useCopied();
	const cancel = useGuildAction(
		() => api.delete(`${linksPath(tag)}/${link.id}`),
		{ success: "Link cancelled." }
	);
	const path = `/guilds/invite/${link.code}`;
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-tint p-3">
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium font-mono text-sm">{path}</p>
				<p className="text-muted-foreground text-xs">
					{usesText(link)}
					{" · ends "}
					<RelativeTime date={link.expiresAt} withTitle />
					{link.by ? ` · by ${link.by.name}` : ""}
				</p>
			</div>
			<div className="flex gap-2">
				<Button
					onClick={async () => {
						if (!(await copy(`${window.location.origin}${path}`))) {
							toast.error("Could not copy the link");
						}
					}}
					size="sm"
					variant="secondary"
				>
					<CopyCheckIcon className="size-4" copied={copied} />
					{copied ? "Copied" : "Copy"}
				</Button>
				<Button
					busy={cancel.isPending}
					onClick={() => cancel.mutate()}
					size="sm"
					variant="outline"
				>
					Cancel link
				</Button>
			</div>
		</li>
	);
}

/** Officers and the owner: the guild's working invite links, and a new one. */
export function InviteLinks({ tag }: { tag: string }) {
	const [days, setDays] = useState<string>("7");
	const [uses, setUses] = useState<string>("10");
	const links = useQuery({
		queryFn: () => api.get<GuildLinks>(linksPath(tag)),
		queryKey: ["guilds", tag, "links"],
	});
	const create = useGuildAction(
		() =>
			api.post<GuildLink>(linksPath(tag), {
				days: Number(days),
				maxUses: uses === NO_LIMIT ? null : Number(uses),
			}),
		{ success: "Link ready. Copy it and send it." }
	);
	const items = links.data?.items ?? [];
	const atCap = items.length >= GUILD_MAX_OPEN_LINKS;
	return (
		<div className="space-y-4">
			<p className="text-muted-foreground text-sm">
				Anyone who opens the link can join, even when the guild is invite only.
			</p>
			<form
				className="flex flex-wrap items-end gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					create.mutate();
				}}
			>
				<Field className="w-auto min-w-28 flex-1">
					<FieldLabel htmlFor="guild-link-days">Works for</FieldLabel>
					<OptionSelect
						id="guild-link-days"
						onValueChange={setDays}
						options={DAY_OPTIONS}
						value={days}
					/>
				</Field>
				<Field className="w-auto min-w-28 flex-1">
					<FieldLabel htmlFor="guild-link-uses">Use limit</FieldLabel>
					<OptionSelect
						id="guild-link-uses"
						onValueChange={setUses}
						options={USE_OPTIONS}
						value={uses}
					/>
				</Field>
				<Button busy={create.isPending} disabled={atCap} type="submit">
					Make a link
				</Button>
			</form>
			{atCap ? (
				<p className="text-muted-foreground text-xs">
					{GUILD_MAX_OPEN_LINKS} links are open, the most a guild can have.
					Cancel one to make another.
				</p>
			) : null}
			{links.isPending ? <Skeleton className="h-16 w-full rounded-lg" /> : null}
			{links.isError ? (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="text-muted-foreground text-sm">
						{errorMessage(links.error, "Couldn't load the links.")}
					</p>
					<Button
						busy={links.isFetching}
						onClick={() => links.refetch()}
						size="sm"
						type="button"
						variant="outline"
					>
						Retry
					</Button>
				</div>
			) : null}
			{items.length > 0 ? (
				<ul className="space-y-1">
					{items.map((link) => (
						<LinkRow key={link.id} link={link} tag={tag} />
					))}
				</ul>
			) : null}
		</div>
	);
}
