"use client";

// Mission Maker (#919): build a Mann vs. Machine mission wave by wave, check
// it as you go, and take it away as a .pop file the server runs. Missions
// that use rafmod's keys keep them, in "Other keys" fields and on import.
// A draft saved to the account has a share link, `?m=<slug>`, that opens it
// as a draft for whoever follows it. `?copy=<workshop id>` opens a copy of a
// Workshop mission as a new one (./use-mission-copy).

import { slugSchema } from "@hype/contracts/tf2-creations/common";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import {
	CopyPlusIcon,
	FileUpIcon,
	FolderOpenIcon,
	Loader2Icon,
	PlusIcon,
	Trash2Icon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import { useMe } from "@/hooks/use-me";
import { type Mission, withNewIds } from "@/lib/mvm/mission";
import { getMission } from "@/lib/tf2/missions";
import { toast } from "@/lib/toast";

import { AccountBar } from "./account-bar";
import { ImportPanel } from "./import-panel";
import {
	detailMission,
	type MissionDetail,
	missionErrorText,
	missionVersion,
	remoteOf,
} from "./mission-account";
import {
	type Draft,
	type DraftStore,
	hasUnsavedChanges,
	loadActiveId,
	newDraft,
	onDraftsStored,
	openDraftStore,
	saveActiveId,
} from "./mission-drafts";
import { TOUCH_PICK, TOUCH_ROW } from "./touch";
import { useMissionCopy } from "./use-mission-copy";

/** As tall as the screen, so the note under the page stays put meanwhile. */
function Opening({ children }: { children: string }) {
	return (
		<p className="flex min-h-svh items-start gap-2 py-10 text-muted-foreground text-sm">
			<Loader2Icon className="mt-0.5 size-4 animate-spin" />
			{children}
		</p>
	);
}

// Drafts live in the browser, so the server never draws these: they load after
// the page itself and stay out of its first-load budget (bundle-budget.ts).
const MissionEditor = dynamic(
	() => import("./mission-editor").then((m) => m.MissionEditor),
	{ loading: () => <Opening>Opening the editor…</Opening>, ssr: false }
);
const MissionsDialog = dynamic(
	() => import("./missions-dialog").then((m) => m.MissionsDialog),
	{ ssr: false }
);
const NewMissionDialog = dynamic(
	() => import("./preset-missions").then((m) => m.NewMissionDialog),
	{ ssr: false }
);

/** Delete in two steps, so one stray click loses nothing. */
function DeleteDraft({ onDelete }: { onDelete: () => void }) {
	const [asking, setAsking] = useState(false);
	if (!asking) {
		return (
			<Button
				className={cn("col-span-3", TOUCH_ROW)}
				onClick={() => setAsking(true)}
				variant="outline"
			>
				<Trash2Icon data-icon="inline-start" />
				Delete
			</Button>
		);
	}
	return (
		<>
			<Button
				className={cn("col-span-3", TOUCH_ROW)}
				onClick={onDelete}
				variant="destructive"
			>
				Delete this draft
			</Button>
			<Button
				className={cn("col-span-3 col-start-4", TOUCH_ROW)}
				onClick={() => setAsking(false)}
				variant="outline"
			>
				Keep it
			</Button>
		</>
	);
}

const draftLabel = (draft: Draft) =>
	`${draft.mission.name.trim() || "Untitled"} (${draft.mission.map || "no map"})`;

/** The address key of the saved mission on screen. */
const SLUG_KEY = "m";

/** The saved mission the address names, if it names a well-formed one. */
function linkedSlug(): string | null {
	const named = new URLSearchParams(window.location.search).get(SLUG_KEY);
	return named && slugSchema.safeParse(named).success ? named : null;
}

/** Keeps the address on the open draft's saved mission, for reload and share. */
function writeSlug(draft: Draft | undefined) {
	const slug = draft?.remote?.slug;
	const query = new URLSearchParams(window.location.search);
	if (query.get(SLUG_KEY) === (slug ?? null)) {
		return;
	}
	if (slug) {
		query.set(SLUG_KEY, slug);
	} else {
		query.delete(SLUG_KEY);
	}
	const search = query.toString();
	window.history.replaceState(
		null,
		"",
		search ? `?${search}` : window.location.pathname
	);
}

const withoutRemote = ({ remote: _gone, ...draft }: Draft): Draft => draft;

export function MissionMaker() {
	const { data: me } = useMe();
	const [drafts, setDrafts] = useState<Draft[] | null>(null);
	const [activeId, setActiveId] = useState("");
	const [importing, setImporting] = useState(false);
	const [browsing, setBrowsing] = useState(false);
	const [starting, setStarting] = useState(false);
	const [saved, setSaved] = useState(true);
	// The latest list and pick, for answers that arrive after a fetch.
	const latest = useRef({ activeId: "", drafts: [] as Draft[] });

	const store = useRef<DraftStore | null>(null);

	/** Draws a list; the pick may be gone when another tab deleted it. */
	const show = useCallback((next: Draft[], nextActive: string): string => {
		const list = next.length > 0 ? next : [newDraft()];
		const pick = list.find((d) => d.id === nextActive) ?? list[0];
		const pickId = pick?.id ?? "";
		latest.current = { activeId: pickId, drafts: list };
		setDrafts(list);
		setActiveId(pickId);
		writeSlug(pick);
		return pickId;
	}, []);

	const commit = useCallback(
		(next: Draft[], nextActive: string) => {
			store.current ??= openDraftStore();
			const { drafts: list, kept } = store.current.save(next);
			setSaved(kept);
			saveActiveId(show(list, nextActive));
		},
		[show]
	);

	/** A new draft in front of the others. */
	const add = useCallback(
		(mission?: Mission) => {
			const draft = newDraft(mission);
			setImporting(false);
			commit([draft, ...latest.current.drafts], draft.id);
		},
		[commit]
	);

	/** A saved mission into a draft: the one made from it before, or a new one. */
	const openSaved = useCallback(
		(detail: MissionDetail) => {
			const list = latest.current.drafts;
			const linked = list.find((d) => d.remote?.slug === detail.slug);
			if (linked && hasUnsavedChanges(linked)) {
				commit(list, linked.id);
				toast.info(
					"Opened your draft of it, with the changes you haven't saved."
				);
				return;
			}
			const read = detailMission(detail);
			if (!read.ok) {
				toast.error(`That mission's file can't be read: ${read.error}.`);
				return;
			}
			const now = Date.now();
			const remote = remoteOf(detail, now);
			const draft: Draft = linked
				? { ...linked, mission: read.mission, remote, updatedAt: now }
				: { ...newDraft(read.mission), remote, updatedAt: now };
			const rest = list.filter((d) => d.id !== draft.id);
			commit([draft, ...rest], draft.id);
		},
		[commit]
	);

	/** The open draft as another device saved it since; never over changes. */
	const openNewer = useCallback(
		(detail: MissionDetail) => {
			const { activeId: current, drafts: list } = latest.current;
			const draft = list.find((d) => d.id === current);
			if (
				draft?.remote?.slug === detail.slug &&
				draft.remote.version !== missionVersion(detail) &&
				!hasUnsavedChanges(draft)
			) {
				openSaved(detail);
			}
		},
		[openSaved]
	);

	useEffect(() => {
		store.current = openDraftStore();
		const { stored } = store.current;
		const list = stored.length > 0 ? stored : [newDraft()];
		const slug = linkedSlug();
		const linked = list.find((d) => slug && d.remote?.slug === slug);
		const remembered = loadActiveId();
		const first = linked ?? list.find((d) => d.id === remembered) ?? list[0];
		latest.current = { activeId: first?.id ?? "", drafts: list };
		setDrafts(list);
		setActiveId(first?.id ?? "");
		let live = true;
		if (slug && !linked) {
			getMission(slug).then(
				(detail) => {
					if (live) {
						openSaved(detail);
					}
				},
				(error: unknown) => {
					if (live) {
						toast.error(missionErrorText(error));
						writeSlug(first);
					}
				}
			);
		} else {
			writeSlug(first);
			if (first?.remote && !hasUnsavedChanges(first)) {
				getMission(first.remote.slug).then(
					(detail) => {
						if (live) {
							openNewer(detail);
						}
					},
					() => undefined
				);
			}
		}
		return () => {
			live = false;
		};
	}, [openNewer, openSaved]);
	// Another tab saved a draft: show it here too, so neither writes over it.
	useEffect(
		() =>
			onDraftsStored(() => {
				const { activeId: current, drafts: mine } = latest.current;
				if (store.current) {
					show(store.current.read(mine), current);
				}
			}),
		[show]
	);
	// After the effect above, which loads the drafts the copy joins.
	useMissionCopy(add);

	const active = drafts?.find((d) => d.id === activeId);
	if (!(drafts && active)) {
		return <Opening>Opening your drafts…</Opening>;
	}

	const select = (id: string) => {
		latest.current = { ...latest.current, activeId: id };
		setActiveId(id);
		saveActiveId(id);
		writeSlug(drafts.find((d) => d.id === id));
	};
	const update = (mission: Mission) =>
		commit(
			drafts.map((d) =>
				d.id === active.id ? { ...d, mission, updatedAt: Date.now() } : d
			),
			active.id
		);
	const remove = () => {
		// The first of the others opens, or a new draft when none is left.
		commit(
			drafts.filter((d) => d.id !== active.id),
			""
		);
	};
	const onSaved = (draftId: string, detail: MissionDetail, at: number) => {
		const { activeId: current, drafts: list } = latest.current;
		const next = list.map((d) =>
			d.id === draftId ? { ...d, remote: remoteOf(detail, at) } : d
		);
		commit(next, current);
	};
	const onDeleted = (slug: string) => {
		const { activeId: current, drafts: list } = latest.current;
		const next = list.map((d) =>
			d.remote?.slug === slug ? withoutRemote(d) : d
		);
		commit(next, current);
	};

	return (
		<div className="grid gap-6">
			<div className="grid grid-cols-1 gap-3">
				{/* On a phone: the draft and New, then two rows of two. */}
				<div className="grid grid-cols-6 gap-2 sm:flex sm:flex-wrap sm:items-center">
					<div className="col-span-4 min-w-0">
						<OptionSelect
							aria-label="Draft"
							className={cn(TOUCH_PICK, "sm:w-72")}
							onValueChange={select}
							options={drafts.map((d) => ({
								label: draftLabel(d),
								value: d.id,
							}))}
							value={active.id}
						/>
					</div>
					<Button
						className={cn("col-span-2", TOUCH_ROW)}
						onClick={() => setStarting(true)}
						variant="outline"
					>
						<PlusIcon data-icon="inline-start" />
						New
					</Button>
					<Button
						className={cn("col-span-3", TOUCH_ROW)}
						onClick={() =>
							add({
								...withNewIds(active.mission),
								name: `${active.mission.name} copy`,
							})
						}
						variant="outline"
					>
						<CopyPlusIcon data-icon="inline-start" />
						Duplicate
					</Button>
					<Button
						aria-expanded={importing}
						className={cn("col-span-3", TOUCH_ROW)}
						onClick={() => setImporting((open) => !open)}
						variant={importing ? "secondary" : "outline"}
					>
						<FileUpIcon data-icon="inline-start" />
						Import .pop
					</Button>
					<Button
						className={cn("col-span-3", TOUCH_ROW)}
						onClick={() => setBrowsing(true)}
						variant="outline"
					>
						<FolderOpenIcon data-icon="inline-start" />
						Missions
					</Button>
					<DeleteDraft key={active.id} onDelete={remove} />
				</div>
				<p className="text-muted-foreground text-xs">
					{saved
						? "Drafts save in this browser as you type. Save one to your account to open it on any device or share its link."
						: "This browser is not keeping drafts (private window or full storage). Save to your account or download the .pop file before you leave."}
				</p>
				<AccountBar draft={active} key={active.id} onSaved={onSaved} />
				{importing ? (
					<ImportPanel map={active.mission.map} onImport={add} />
				) : null}
			</div>
			<MissionEditor
				key={active.id}
				mission={active.mission}
				onChange={update}
			/>
			<NewMissionDialog
				onBlank={() => add()}
				onOpen={add}
				onOpenChange={setStarting}
				open={starting}
			/>
			<MissionsDialog
				onDeleted={onDeleted}
				onOpen={openSaved}
				onOpenChange={setBrowsing}
				onPreset={add}
				open={browsing}
				signedIn={Boolean(me)}
			/>
		</div>
	);
}
