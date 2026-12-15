"use client";

import type { ProgressionAdminOverview } from "@hype/contracts/progression";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { ContractRanksAdmin } from "./contract-ranks-admin";
import { ContractTasksDialog } from "./contract-tasks";
import { formatDateRange } from "./format";
import { Section, SectionEmpty } from "./section";

export type AdminOverview = ProgressionAdminOverview;

const BASE = "/api/progression/admin";

/** Start and end of a battle pass; nothing for one imported without dates. */
function CampaignDates({ end, start }: { end: string; start: string }) {
	const dates = formatDateRange(start, end);
	return dates ? (
		<p className="text-muted-foreground text-xs">{dates}</p>
	) : null;
}

function useAdminMutation<T>(fn: (input: T) => Promise<unknown>, ok: string) {
	const router = useRouter();
	return useMutation({
		mutationFn: fn,
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSuccess: () => {
			toast.success(ok);
			router.refresh();
		},
	});
}

function NewCampaignForm() {
	const create = useAdminMutation(
		(body: Record<string, unknown>) => api.post(`${BASE}/campaigns`, body),
		"Campaign created"
	);
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		// datetime-local is the viewer's zone: send ISO with a zone.
		const iso = (name: string) => {
			const date = new Date(String(form.get(name) ?? ""));
			return Number.isNaN(date.getTime()) ? "" : date.toISOString();
		};
		create.mutate({
			banner: String(form.get("banner") ?? ""),
			enabled: true,
			endsAt: iso("endsAt"),
			name: String(form.get("name") ?? ""),
			slug: String(form.get("slug") ?? ""),
			startsAt: iso("startsAt"),
		});
	};
	return (
		<form className="grid gap-3 p-3 sm:grid-cols-2" onSubmit={onSubmit}>
			<div className="space-y-1">
				<Label htmlFor="bp-name">Name</Label>
				<Input id="bp-name" name="name" required />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-slug">Slug</Label>
				<Input id="bp-slug" name="slug" pattern="[a-z0-9\-_]+" required />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-start">Start</Label>
				<Input id="bp-start" name="startsAt" required type="date" />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-end">End</Label>
				<Input id="bp-end" name="endsAt" required type="date" />
			</div>
			<div className="space-y-1 sm:col-span-2">
				<Label htmlFor="bp-banner">Banner URL (https:// or /path)</Label>
				<Input id="bp-banner" name="banner" />
			</div>
			<div className="sm:col-span-2">
				<Button disabled={create.isPending} size="sm" type="submit">
					Create campaign
				</Button>
			</div>
		</form>
	);
}

export function ProgressionAdmin({ data }: { data: AdminOverview }) {
	const [filter, setFilter] = useState("");
	const [editing, setEditing] = useState<{ id: string; name: string } | null>(
		null
	);
	const toggleQuest = useAdminMutation(
		({ id, enabled }: { id: string; enabled: boolean }) =>
			api.patch(`${BASE}/quests/${id}`, { enabled }),
		"Quest updated"
	);
	const toggleCampaign = useAdminMutation(
		({ id, enabled }: { id: string; enabled: boolean }) =>
			api.patch(`${BASE}/campaigns/${id}`, { enabled }),
		"Campaign updated"
	);
	const toggleContract = useAdminMutation(
		({ id, enabled }: { id: string; enabled: boolean }) =>
			api.patch(`${BASE}/contracts/${id}`, { enabled }),
		"Contract updated"
	);
	const restock = useAdminMutation(
		(v: { onlyEmpty: boolean; reason: string }) =>
			api.post(`${BASE}/contracts/restock`, v),
		"Contracts restocked"
	);
	const quests = data.quests.filter((q) =>
		q.description.toLowerCase().includes(filter.toLowerCase())
	);

	return (
		<Tabs defaultValue="quests">
			<TabsList variant="line">
				<TabsTrigger value="quests">Quests</TabsTrigger>
				<TabsTrigger value="campaigns">Battle passes</TabsTrigger>
				<TabsTrigger value="contracts">Contracts</TabsTrigger>
			</TabsList>
			<TabsContent className="space-y-3 pt-4" value="quests">
				<Input
					aria-label="Filter quests"
					className="max-w-sm"
					onChange={(e) => setFilter(e.target.value)}
					placeholder="Filter quests…"
					value={filter}
				/>
				<Section title={`Quests (${quests.length})`}>
					{quests.length === 0 ? (
						<SectionEmpty>No quests.</SectionEmpty>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Description</TableHead>
									<TableHead className="w-20 text-right">Points</TableHead>
									<TableHead className="w-20 text-right">Reward</TableHead>
									<TableHead className="w-24">Enabled</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{quests.map((q) => (
									<TableRow key={q.id}>
										<TableCell className="whitespace-normal">
											{q.description}
										</TableCell>
										<TableCell className="text-right font-mono">
											{q.points}
										</TableCell>
										<TableCell className="text-right font-mono">
											{q.reward}
										</TableCell>
										<TableCell>
											<Switch
												aria-label="Enabled"
												checked={q.enabled}
												onCheckedChange={(enabled) =>
													toggleQuest.mutate({ enabled, id: q.id })
												}
											/>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</Section>
			</TabsContent>
			<TabsContent className="space-y-3 pt-4" value="campaigns">
				<Section title="New battle pass">
					<NewCampaignForm />
				</Section>
				<Section
					description="Reward tracks: PUT /api/progression/admin/campaigns/:id/rewards"
					title="Battle passes"
				>
					{data.campaigns.length === 0 ? (
						<SectionEmpty>No campaigns.</SectionEmpty>
					) : (
						<ul className="divide-y">
							{data.campaigns.map((c) => (
								<li
									className="flex items-center justify-between gap-3 px-3 py-2.5"
									key={c.id}
								>
									<div>
										<p className="font-medium text-sm">
											{c.name}{" "}
											<span className="font-mono text-muted-foreground text-xs">
												/{c.slug}
											</span>
										</p>
										<CampaignDates end={c.endsAt} start={c.startsAt} />
									</div>
									<Switch
										aria-label="Enabled"
										checked={c.enabled}
										onCheckedChange={(enabled) =>
											toggleCampaign.mutate({ enabled, id: c.id })
										}
									/>
								</li>
							))}
						</ul>
					)}
				</Section>
			</TabsContent>
			<TabsContent className="space-y-3 pt-4" value="contracts">
				<div className="flex gap-2">
					<ReasonDialog
						confirmLabel="Restock now"
						description="Replaces every player's contract offer and announces it in game."
						onConfirm={(reason) => restock.mutate({ onlyEmpty: false, reason })}
						title="Restock all contracts?"
						trigger={<Button disabled={restock.isPending} size="sm" />}
					>
						Restock now
					</ReasonDialog>
					<ReasonDialog
						confirmLabel="Restock empty"
						description="Fills only players whose contract board is empty."
						onConfirm={(reason) => restock.mutate({ onlyEmpty: true, reason })}
						title="Restock empty contract boards?"
						trigger={
							<Button
								disabled={restock.isPending}
								size="sm"
								variant="outline"
							/>
						}
					>
						Restock empty only
					</ReasonDialog>
				</div>
				<ContractRanksAdmin />
				<Section title="Contracts">
					{data.contracts.length === 0 ? (
						<SectionEmpty>No contracts.</SectionEmpty>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Contract</TableHead>
									<TableHead className="text-right">Max</TableHead>
									<TableHead className="text-right">Chance</TableHead>
									<TableHead className="text-right">Expires</TableHead>
									<TableHead>Tasks</TableHead>
									<TableHead className="w-24">Enabled</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{data.contracts.map((c) => (
									<TableRow key={c.id}>
										<TableCell>
											{c.name || `#${c.legacyId ?? c.id.slice(-6)}`}
											{c.season ? (
												<Badge className="ml-2" variant="secondary">
													{c.season}
												</Badge>
											) : null}
										</TableCell>
										<TableCell className="text-right font-mono">
											{c.maxQuantity}
										</TableCell>
										<TableCell className="text-right font-mono">
											{c.chance}%
										</TableCell>
										<TableCell className="text-right font-mono">
											{Math.round(c.expireSeconds / 3600)}h
										</TableCell>
										<TableCell>
											<div className="flex items-center gap-2">
												{(c.taskCount ?? 0) === 0 ? (
													<Badge variant="destructive">No tasks</Badge>
												) : (
													<span className="font-mono">{c.taskCount}</span>
												)}
												<Button
													onClick={() =>
														setEditing({
															id: c.id,
															name:
																c.name || `#${c.legacyId ?? c.id.slice(-6)}`,
														})
													}
													size="sm"
													variant="outline"
												>
													Edit
												</Button>
											</div>
										</TableCell>
										<TableCell>
											<Switch
												aria-label="Enabled"
												checked={c.enabled}
												onCheckedChange={(enabled) =>
													toggleContract.mutate({ enabled, id: c.id })
												}
											/>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</Section>
				<p className="text-muted-foreground text-xs">
					<Badge variant="outline">Note</Badge> Contracts also restock daily via
					the <span className="font-mono">restock-contracts</span> job. A
					contract without tasks is never offered.
				</p>
				{editing ? (
					<ContractTasksDialog
						contractId={editing.id}
						name={editing.name}
						onOpenChange={(open) => {
							if (!open) {
								setEditing(null);
							}
						}}
						open
					/>
				) : null}
			</TabsContent>
		</Tabs>
	);
}
