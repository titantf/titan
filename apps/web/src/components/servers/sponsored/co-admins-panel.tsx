"use client";

import type {
	SponsoredPerson,
	SponsoredServerPanel,
} from "@hype/contracts/sponsored-server-panel";
import { SPONSORED_CO_ADMINS_MAX } from "@hype/contracts/staff-sponsored-servers";
import { Button } from "@hype/ui/components/button";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { UserAvatar } from "@/components/core/user-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";

import { sponsoredApi, useSavePanel } from "./panel-queries";

function PersonRow({
	action,
	note,
	person,
}: {
	action?: ReactNode;
	note: string;
	person: SponsoredPerson;
}) {
	return (
		<li className="flex items-center gap-3 py-2">
			<UserAvatar className="size-8" user={person} />
			<span className="flex min-w-0 flex-1 flex-col">
				<PlayerLink
					className="truncate font-medium text-sm hover:underline"
					steamId={person.steamId}
				>
					{person.name || person.steamId}
				</PlayerLink>
				<span className="text-muted-foreground text-xs">{note}</span>
			</span>
			{action}
		</li>
	);
}

function AddCoAdmin({
	busy,
	onAdd,
}: {
	busy: boolean;
	onAdd: (query: string, clear: () => void) => void;
}) {
	const id = useId();
	const [query, setQuery] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (query.trim()) {
			onAdd(query.trim(), () => setQuery(""));
		}
	};
	return (
		<form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={submit}>
			<Field className="min-w-0 flex-1 basis-60">
				<FieldLabel htmlFor={id}>Add a co-admin</FieldLabel>
				<Input
					autoComplete="off"
					id={id}
					maxLength={100}
					onChange={(e) => setQuery(e.target.value)}
					placeholder="Steam ID or profile URL name"
					value={query}
				/>
			</Field>
			<Button busy={busy} disabled={!query.trim()} type="submit">
				Add
			</Button>
		</form>
	);
}

/** Who runs the server together with its owner; a co-admin does not change it. */
export function SponsoredCoAdminsPanel({
	server,
}: {
	server: SponsoredServerPanel;
}) {
	const canEdit = server.role !== "co-admin";
	const steamIds = server.coAdmins.map((person) => person.steamId);
	const put = (next: string[]) =>
		api.put<SponsoredServerPanel>(sponsoredApi(server.id, "/co-admins"), {
			steamIds: next,
		});
	const add = useSavePanel(server.id, {
		done: () => "Co-admin added",
		failed: "Could not add this player",
		request: async (q: string) => {
			const { steamId } = await api.get<{ steamId: string }>(
				"/api/inventory/resolve",
				{ q }
			);
			return put([...steamIds, steamId]);
		},
	});
	const remove = useSavePanel(server.id, {
		done: () => "Co-admin removed",
		failed: "Could not remove this co-admin",
		request: (steamId: string) => put(steamIds.filter((s) => s !== steamId)),
	});
	const busy = add.isPending || remove.isPending;
	const full = steamIds.length >= SPONSORED_CO_ADMINS_MAX;
	return (
		<Panel aria-label="People">
			<PanelTitle
				hint="Co-admins can do everything on this page except change the co-admins. They get no moderator rights in the game."
				title="People"
			/>
			<ul className="mt-2">
				<PersonRow note="Owner" person={server.owner} />
				{server.coAdmins.map((person) => (
					<PersonRow
						action={
							canEdit ? (
								<ConfirmButton
									busy={remove.isPending && remove.variables === person.steamId}
									confirmLabel="Remove"
									description="They can no longer open this page."
									destructive
									disabled={busy}
									label={`Remove ${person.name || person.steamId}`}
									onConfirm={() => remove.mutate(person.steamId)}
									title={`Remove ${person.name || person.steamId} as co-admin?`}
								>
									Remove
								</ConfirmButton>
							) : null
						}
						key={person.steamId}
						note="Co-admin"
						person={person}
					/>
				))}
			</ul>
			{canEdit && !full ? (
				<AddCoAdmin
					busy={busy}
					onAdd={(query, clear) => add.mutate(query, { onSuccess: clear })}
				/>
			) : null}
			{canEdit && full ? (
				<p className="mt-2 text-muted-foreground text-sm">
					A server can have {SPONSORED_CO_ADMINS_MAX} co-admins. Remove one to
					add somebody else.
				</p>
			) : null}
		</Panel>
	);
}
