"use client";

import type {
	ArticleCard,
	HelpCategory,
	Person,
} from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { CheckIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";
import { PersonAvatar } from "./person-chip";
import { ArticleStatusBadge } from "./status-badge";

type ReviewRow = ArticleCard & { author: Person };

/** Pending / rejected help articles with inline Approve / Reject / Restore. */
export function ReviewTable({
	rows,
	empty,
	words = [],
}: {
	rows: ReviewRow[];
	empty: string;
	/** Searched words, marked in the author and title. */
	words?: readonly string[];
}) {
	const router = useRouter();
	const act = useSubmit(
		(v: {
			number: number;
			action: "approve" | "reject" | "restore";
			reason?: string;
		}) =>
			api.post(`/api/support/help/articles/${v.number}/moderate`, {
				action: v.action,
				reason: v.reason,
			}),
		{ onSuccess: () => router.refresh(), success: "Article updated." }
	);
	if (rows.length === 0) {
		return (
			<p className="rounded-lg bg-tint p-4 text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	return (
		<div className="overflow-hidden rounded-lg bg-tint">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Last updated</TableHead>
						<TableHead>User</TableHead>
						<TableHead>Title</TableHead>
						<TableHead className="hidden md:table-cell">Topic</TableHead>
						<TableHead>Status</TableHead>
						<TableHead className="text-right">Actions</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((a) => (
						<TableRow key={a.id}>
							<TableCell className="text-muted-foreground text-xs">
								<RelativeTime date={a.editedAt} />
							</TableCell>
							<TableCell>
								<Link
									className="flex items-center gap-2 hover:underline"
									href={{
										pathname: "/admin/support/help",
										query: { userId: a.author.id },
									}}
								>
									<PersonAvatar className="size-5" person={a.author} />
									<span className="max-w-32 truncate text-xs">
										<Highlight text={a.author.name} words={words} />
									</span>
								</Link>
							</TableCell>
							<TableCell className="max-w-0">
								<Link
									className="block truncate font-medium hover:underline"
									href={`/help/article/${a.number}` as Route}
								>
									<Highlight text={a.title} words={words} />
								</Link>
							</TableCell>
							<TableCell className="hidden text-xs md:table-cell">
								<Highlight text={a.category.name} words={words} />
							</TableCell>
							<TableCell>
								<ArticleStatusBadge status={a.status} />
							</TableCell>
							<TableCell className="text-right">
								<div className="flex justify-end gap-1">
									{a.status === "pending" ? (
										<Button
											aria-label="Approve"
											disabled={act.isPending}
											onClick={() =>
												act.mutate({ action: "approve", number: a.number })
											}
											size="icon-sm"
											variant="ghost"
										>
											<CheckIcon />
										</Button>
									) : null}
									{a.status === "rejected" ? (
										<Button
											aria-label="Restore"
											disabled={act.isPending}
											onClick={() =>
												act.mutate({ action: "restore", number: a.number })
											}
											size="icon-sm"
											variant="ghost"
										>
											<RotateCcwIcon />
										</Button>
									) : (
										<ReasonDialog
											confirmLabel="Reject"
											description="The author is notified with your reason."
											destructive
											onConfirm={(reason) =>
												act.mutate({
													action: "reject",
													number: a.number,
													reason,
												})
											}
											title={`Reject article #${a.number}?`}
											trigger={
												<Button
													aria-label="Reject"
													disabled={act.isPending}
													size="icon-sm"
													variant="ghost"
												/>
											}
										>
											<Trash2Icon />
										</ReasonDialog>
									)}
								</div>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

/** Help topics (categories) management — admin only. */
export function TopicManager({ topics }: { topics: HelpCategory[] }) {
	const router = useRouter();
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [priority, setPriority] = useState("0");
	const create = useSubmit(
		() =>
			api.post("/api/support/admin/help/categories", {
				description,
				name,
				priority: Number(priority) || 0,
			}),
		{
			onSuccess: () => {
				setName("");
				setDescription("");
				router.refresh();
			},
			success: "Topic created.",
		}
	);
	const update = useSubmit(
		(v: { id: string; priority: number }) =>
			api.patch(`/api/support/admin/help/categories/${v.id}`, {
				priority: v.priority,
			}),
		{ onSuccess: () => router.refresh() }
	);
	const remove = useSubmit(
		(v: { id: string; reason: string }) =>
			api.delete(`/api/support/admin/help/categories/${v.id}`, {
				reason: v.reason,
			}),
		{
			onSuccess: () => router.refresh(),
			success: "Topic deleted; its articles moved to General.",
		}
	);
	return (
		<div className="space-y-3">
			<div className="overflow-hidden rounded-lg bg-tint">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="w-24">Priority</TableHead>
							<TableHead>Name</TableHead>
							<TableHead className="hidden md:table-cell">
								Description
							</TableHead>
							<TableHead className="w-12" />
						</TableRow>
					</TableHeader>
					<TableBody>
						{topics.map((t) => (
							<TableRow key={t.id}>
								<TableCell>
									<Input
										aria-label="Priority"
										className="h-7 w-16"
										defaultValue={t.priority}
										onBlur={(e) => {
											const p = Number(e.target.value);
											if (Number.isFinite(p) && p !== t.priority) {
												update.mutate({ id: t.id, priority: p });
											}
										}}
										type="number"
									/>
								</TableCell>
								<TableCell className="font-medium">{t.name}</TableCell>
								<TableCell className="hidden max-w-0 truncate text-muted-foreground text-xs md:table-cell">
									{t.description}
								</TableCell>
								<TableCell>
									<ReasonDialog
										confirmLabel="Delete topic"
										description="Its articles move to General."
										destructive
										onConfirm={(reason) => remove.mutate({ id: t.id, reason })}
										title={`Delete the help topic "${t.name}"?`}
										trigger={
											<Button
												aria-label={`Delete ${t.name}`}
												disabled={remove.isPending}
												size="icon-sm"
												variant="ghost"
											/>
										}
									>
										<Trash2Icon />
									</ReasonDialog>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			<form
				className="flex flex-wrap gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					create.mutate(undefined);
				}}
			>
				<Input
					aria-label="Priority"
					className="w-20"
					onChange={(e) => setPriority(e.target.value)}
					placeholder="Priority"
					type="number"
					value={priority}
				/>
				<Input
					aria-label="Name"
					className="w-48"
					maxLength={100}
					onChange={(e) => setName(e.target.value)}
					placeholder="Name"
					required
					value={name}
				/>
				<Input
					aria-label="Description"
					className="min-w-48 flex-1"
					maxLength={1000}
					onChange={(e) => setDescription(e.target.value)}
					placeholder="Description"
					value={description}
				/>
				<Button disabled={create.isPending} type="submit">
					Add topic
				</Button>
			</form>
		</div>
	);
}
