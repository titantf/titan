"use client";

import type { BlogWriter } from "@hype/contracts/blog-drafts-schemas";
import { Button } from "@hype/ui/components/button";
import { PlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { PickerShell } from "@/components/admin/pickers/picker-shell";
import { PlayerSearch } from "@/components/admin/pickers/player-search";
import { ConfirmButton } from "@/components/core/confirm-button";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { useSetWriter, useWriters } from "./queries";

function WriterRow({
	canChange,
	writer: { createdAt, grantedBy, user },
}: {
	canChange: boolean;
	writer: BlogWriter;
}) {
	const set = useSetWriter();
	return (
		<Panel className="grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-center">
			<Person
				avatar={user.avatar}
				id={user.id}
				name={user.name}
				steamId={user.steamId}
				sub={user.steamId}
			/>
			<div className="text-muted-foreground text-xs">
				{grantedBy ? `Added by ${grantedBy.name}` : "Added"}
				<StaffTime date={createdAt} />
			</div>
			{canChange ? (
				<ConfirmButton
					busy={set.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					confirmLabel="Remove"
					description="They can't write or send posts any more. Posts they already sent stay in the queue, and published ones stay on the blog."
					destructive
					onConfirm={() => set.mutate({ userId: user.id, writer: false })}
					size="default"
					title={`Take the writer role from ${user.name}?`}
					variant="secondary"
				>
					Remove
				</ConfirmButton>
			) : null}
		</Panel>
	);
}

function AddWriter({ writers }: { writers: readonly BlogWriter[] }) {
	const [open, setOpen] = useState(false);
	const set = useSetWriter();
	const taken = new Set(writers.map(({ user }) => user.id));
	return (
		<>
			<Button
				busy={set.isPending}
				className="pointer-coarse:h-11 max-sm:h-11"
				onClick={() => setOpen(true)}
				type="button"
			>
				<PlusIcon aria-hidden />
				Add writer
			</Button>
			<PickerShell
				description="They can write blog posts and send them to staff. Only staff publish."
				onOpenChange={setOpen}
				open={open}
				title="Add a writer"
			>
				<PlayerSearch
					blockedReason={(user) => {
						if (taken.has(user.id)) {
							return "Already a writer";
						}
						return user.banned ? "Banned" : null;
					}}
					onPick={(user) => {
						setOpen(false);
						set.mutate({ userId: user.id, writer: true });
					}}
				/>
			</PickerShell>
		</>
	);
}

/** Everyone with the writer role. Admins add and remove them. */
export function WriterPeople({ canChange }: { canChange: boolean }) {
	const { data, error, isPending, refetch } = useWriters();
	const writers = data?.items ?? [];
	return (
		<div className="space-y-3">
			{canChange && data ? <AddWriter writers={writers} /> : null}
			<QueryState
				empty={
					<EmptyState
						hint="Writers can write blog posts and send them to staff."
						icon={UsersIcon}
						title="No writers yet"
					/>
				}
				error={firstLoadError({ data, error })}
				isEmpty={writers.length === 0}
				loading={isPending}
				onRetry={refetch}
				skeleton={<SkeletonList className="h-20" count={3} />}
			>
				<ul className="grid gap-3">
					{writers.map((writer) => (
						<li key={writer.user.id}>
							<WriterRow canChange={canChange} writer={writer} />
						</li>
					))}
				</ul>
			</QueryState>
		</div>
	);
}
