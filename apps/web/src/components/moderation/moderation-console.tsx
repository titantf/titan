"use client";

import {
	Sheet,
	SheetContent,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@hype/ui/components/sheet";
import { CheckIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import type { DialogKind } from "./moderation-detail";
import { ActionBar, ModerationDetail } from "./moderation-detail";
import { BanDialog, RemoveDialog, WarnDialog } from "./moderation-dialogs";
import { ModerationList } from "./moderation-list";
import { ModerationLog } from "./moderation-log";
import type { KeyCommand } from "./moderation-logic";
import {
	applyAction,
	countItems,
	KEYS,
	nextAfter,
	reasonCounts,
	undoOf,
	visibleItems,
} from "./moderation-logic";
import type { ModerationSnapshot, ModerationSource } from "./moderation-source";
import {
	BulkBar,
	KeyHints,
	KindChips,
	SearchAndReason,
	StatStrip,
	ViewTabs,
} from "./moderation-toolbar";
import type {
	ModAction,
	ModFilters,
	ModItem,
	ModView,
	ReportReason,
} from "./types";

const ACTION_DONE: Record<ModAction["type"], string> = {
	ban: "Banned",
	dismiss: "Kept",
	lock: "Updated",
	mute: "Muted",
	pin: "Updated",
	remove: "Removed",
	restore: "Restored",
	warn: "Warning sent",
};

const DAY = 86_400_000;

function QueueClear() {
	return (
		<div className="grid place-items-center gap-2 px-6 py-16 text-center">
			<div className="mod-clear-seal grid size-14 place-items-center rounded-full">
				<CheckIcon className="size-7 text-white" strokeWidth={2.5} />
			</div>
			<p className="mt-2 font-semibold">Queue is clear</p>
			<p className="text-muted-foreground max-w-xs text-sm">
				Nothing is waiting. New reports from the forum and the activity feed
				land here.
			</p>
		</div>
	);
}

function EmptyList({ clear }: { clear: boolean }) {
	return clear ? (
		<QueueClear />
	) : (
		<p className="text-muted-foreground px-4 py-12 text-center text-sm">
			Nothing matches these filters.
		</p>
	);
}

const TYPING_TAGS = /^(?:INPUT|TEXTAREA|SELECT)$/u;
const isTyping = (el: EventTarget | null) =>
	el instanceof HTMLElement &&
	(el.isContentEditable || TYPING_TAGS.test(el.tagName));

/** Single-key shortcuts, off while typing, in a dialog, or on the log. */
function useQueueKeys(
	commands: Record<KeyCommand, () => void>,
	enabled: boolean
) {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const cmd = KEYS[e.key.toLowerCase()];
			const modified = e.metaKey || e.ctrlKey || e.altKey;
			if (!(enabled && cmd) || modified || isTyping(e.target)) {
				return;
			}
			e.preventDefault();
			commands[cmd]();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});
}

function Dialogs({
	open,
	ids,
	seq,
	items,
	onAct,
	onOpen,
}: {
	open: DialogKind | null;
	ids: string[];
	seq: number;
	items: ModItem[];
	onAct: (ids: string[], action: ModAction) => void;
	onOpen: (d: DialogKind | null) => void;
}) {
	const first = ids.length === 1 ? items.find((i) => i.id === ids[0]) : null;
	const top: ReportReason =
		(first ? reasonCounts(first)[0]?.reason : undefined) ?? "spam";
	const authors = new Set(
		items.filter((i) => ids.includes(i.id)).map((i) => i.author.id)
	).size;
	const confirm = (a: ModAction) => onAct(ids, a);
	return (
		<>
			<RemoveDialog
				count={ids.length}
				defaultReason={top}
				key={`remove-${seq}`}
				onConfirm={confirm}
				onOpenChange={(o) => onOpen(o ? "remove" : null)}
				open={open === "remove"}
			/>
			<WarnDialog
				count={authors}
				key={`warn-${seq}`}
				onConfirm={confirm}
				onOpenChange={(o) => onOpen(o ? "warn" : null)}
				open={open === "warn"}
			/>
			<BanDialog
				count={authors}
				key={`ban-${seq}`}
				onConfirm={confirm}
				onOpenChange={(o) => onOpen(o ? "ban" : null)}
				open={open === "ban"}
			/>
		</>
	);
}

export function ModerationConsole({ source }: { source: ModerationSource }) {
	const [data, setData] = useState<ModerationSnapshot | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [view, setView] = useState<ModView>("queue");
	const [kind, setKind] = useState<ModFilters["kind"]>("any");
	const [reason, setReason] = useState<ModFilters["reason"]>("any");
	const [q, setQ] = useState("");
	const [activeId, setActiveId] = useState<string | null>(null);
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const [dialog, setDialog] = useState<DialogKind | null>(null);
	const [dialogIds, setDialogIds] = useState<string[]>([]);
	const [sheetOpen, setSheetOpen] = useState(false);
	/** Bumped on every dialog open, so each dialog starts fresh. */
	const [dialogSeq, setDialogSeq] = useState(0);
	const searchRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		source
			.load()
			.then(setData)
			.catch((e: unknown) =>
				setLoadError(e instanceof Error ? e.message : "Could not load")
			);
	}, [source]);

	const items = data?.items ?? [];
	const log = data?.log ?? [];
	const counts = countItems(items);
	const filters: ModFilters = useMemo(
		() => ({ kind, q, reason, view: view === "log" ? "all" : view }),
		[kind, q, reason, view]
	);
	const list = useMemo(
		() => (view === "log" ? [] : visibleItems(items, filters, Date.now())),
		[items, filters, view]
	);
	const active =
		list.find((i) => i.id === activeId) ?? (view === "log" ? null : list[0]);

	const act = useCallback(
		(ids: string[], action: ModAction, quiet = false) => {
			if (!data || ids.length === 0) {
				return;
			}
			const before = data;
			const next = applyAction(data.items, ids, action, data.actor, Date.now());
			if (next.log.length === 0) {
				return;
			}
			const nextList = visibleItems(next.items, filters, Date.now());
			const leaving = list
				.filter((i) => !nextList.some((n) => n.id === i.id))
				.map((i) => i.id);
			setData({ ...data, items: next.items, log: [...next.log, ...data.log] });
			setActiveId(nextAfter(list, leaving, active?.id ?? null));
			setSelected(new Set());
			source.act(ids, action).catch((e: unknown) => {
				setData(before);
				toast.error(e instanceof Error ? e.message : "That did not save");
			});
			if (quiet) {
				return;
			}
			const undo = undoOf(action);
			const done = ACTION_DONE[action.type];
			toast.success(ids.length > 1 ? `${done} ${ids.length} items` : done, {
				action: undo
					? { label: "Undo", onClick: () => act(ids, undo, true) }
					: undefined,
			});
		},
		[active?.id, data, filters, list, source]
	);

	const openDialog = (d: DialogKind, ids: string[]) => {
		setDialogIds(ids);
		setDialogSeq((n) => n + 1);
		setDialog(d);
	};
	const targetIds = (): string[] => {
		if (selected.size > 0) {
			return [...selected];
		}
		return active ? [active.id] : [];
	};
	const toggle = (id: string) =>
		setSelected((s) => {
			const next = new Set(s);
			if (next.has(id)) {
				next.delete(id);
			} else {
				next.add(id);
			}
			return next;
		});
	const move = (step: number) => {
		if (list.length === 0) {
			return;
		}
		const i = Math.max(
			0,
			list.findIndex((x) => x.id === active?.id)
		);
		const next = list[Math.min(list.length - 1, Math.max(0, i + step))];
		setActiveId(next.id);
		document
			.querySelector(`[data-mod-item="${next.id}"]`)
			?.scrollIntoView({ block: "nearest" });
	};

	useQueueKeys(
		{
			keep: () => act(targetIds(), { type: "dismiss" }),
			lock: () => {
				if (active?.kind === "forum_thread") {
					act([active.id], { locked: !active.locked, type: "lock" });
				}
			},
			next: () => move(1),
			open: () => {
				if (active) {
					window.open(active.url, "_blank", "noopener");
				}
			},
			prev: () => move(-1),
			remove: () => openDialog("remove", targetIds()),
			search: () => searchRef.current?.focus(),
			select: () => {
				if (active) {
					toggle(active.id);
				}
			},
		},
		dialog === null && view !== "log"
	);

	if (loadError) {
		return (
			<div className="rounded-xl border p-8 text-center">
				<p className="font-semibold">The moderation queue did not load</p>
				<p className="text-muted-foreground mt-1 text-sm">{loadError}</p>
			</div>
		);
	}

	const now = Date.now();
	const detail = active ? (
		<ModerationDetail
			item={active}
			onAct={(a) => act([active.id], a)}
			onDialog={(d) => openDialog(d, [active.id])}
		/>
	) : null;

	return (
		<div className="space-y-4">
			{source.notice ? (
				<p className="rounded-lg bg-sky-500/10 px-3 py-2 text-sm text-sky-800 dark:text-sky-200">
					{source.notice}
				</p>
			) : null}

			<StatStrip
				actionsToday={
					log.filter((l) => now - new Date(l.at).getTime() < DAY).length
				}
				counts={counts}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<ViewTabs
					onChange={(v) => {
						setView(v);
						setActiveId(null);
						setSelected(new Set());
					}}
					value={view}
					waiting={counts.waiting}
				/>
				{view === "log" ? null : (
					<SearchAndReason
						onQ={setQ}
						onReason={setReason}
						q={q}
						reason={reason}
						searchRef={searchRef}
					/>
				)}
			</div>

			{view === "log" ? (
				<ModerationLog entries={log} />
			) : (
				<>
					<KindChips onChange={setKind} value={kind} />

					{selected.size > 0 ? (
						<BulkBar
							count={selected.size}
							onClear={() => setSelected(new Set())}
							onKeep={() => act([...selected], { type: "dismiss" })}
							onRemove={() => openDialog("remove", [...selected])}
						/>
					) : null}

					{list.length === 0 ? (
						<div className="rounded-xl border">
							<EmptyList
								clear={
									view === "queue" && kind === "any" && reason === "any" && !q
								}
							/>
						</div>
					) : (
						<div className="grid overflow-hidden rounded-xl border lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
							<div className="lg:max-h-[calc(100svh-14rem)] lg:overflow-y-auto lg:border-r">
								<ModerationList
									activeId={active?.id ?? null}
									items={list}
									onOpen={(id) => {
										setActiveId(id);
										setSheetOpen(
											!window.matchMedia("(min-width: 1024px)").matches
										);
									}}
									onToggle={toggle}
									selected={selected}
								/>
								<KeyHints />
							</div>
							<div className="hidden min-w-0 p-5 lg:block">{detail}</div>
						</div>
					)}

					<Sheet
						onOpenChange={setSheetOpen}
						open={sheetOpen && Boolean(active)}
					>
						{/* Half the screen: the title and the actions stay pinned
						    while the post and its reports scroll between them. */}
						<SheetContent className="gap-0 p-0 lg:hidden" side="bottom">
							<SheetHeader className="py-3 pr-12 pl-4">
								<SheetTitle>Review item</SheetTitle>
							</SheetHeader>
							{active ? (
								<>
									<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
										<ModerationDetail
											actions={false}
											item={active}
											onAct={(a) => act([active.id], a)}
											onDialog={(d) => openDialog(d, [active.id])}
										/>
									</div>
									<SheetFooter className="border-t px-4 py-3">
										<ActionBar
											item={active}
											onAct={(a) => act([active.id], a)}
											onDialog={(d) => openDialog(d, [active.id])}
										/>
									</SheetFooter>
								</>
							) : null}
						</SheetContent>
					</Sheet>
				</>
			)}

			<Dialogs
				ids={dialogIds}
				items={items}
				onAct={act}
				onOpen={setDialog}
				open={dialog}
				seq={dialogSeq}
			/>
		</div>
	);
}
