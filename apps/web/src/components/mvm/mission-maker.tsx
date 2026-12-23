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
import { TOUCH_ROW } from "./fields";
import { ImportPanel } from "./import-panel";
import {
	detailMission,
	type MissionDetail,
	missionErrorText,
	remoteOf,
} from "./mission-account";
import {
	type Draft,
	hasUnsavedChanges,
	loadActiveId,
	loadDrafts,
	newDraft,
	saveActiveId,
	saveDrafts,
} from "./mission-drafts";
import { PresetTargetProvider } from "./preset-source";
import { useMissionCopy } from "./use-mission-copy";

function Opening({ children }: { children: string }) {
	return (
		<p className="flex items-center gap-2 py-10 text-muted-foreground text-sm">
			<Loader2Icon className="size-4 animate-spin" />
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
				className={TOUCH_ROW}
				onClick={() => setAsking(true)}
				size="sm"
				variant="ghost"
			>
				<Trash2Icon data-icon="inline-start" />
				Delete
			</Button>
		);
	}
	return (
		<>
			<Button
				className={TOUCH_ROW}
				onClick={onDelete}
				size="sm"
				variant="destructive"
			>
				Delete this draft
			</Button>
			<Button
				className={TOUCH_ROW}
				onClick={() => setAsking(false)}
				size="sm"
				variant="ghost"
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

	const commit = useCallback((next: Draft[], nextActive: string) => {
		latest.current = { activeId: nextActive, drafts: next };
		setDrafts(next);
		setActiveId(nextActive);
		setSaved(saveDrafts(next));
		saveActiveId(nextActive);
		writeSlug(next.find((d) => d.id === nextActive));
	}, []);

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

	useEffect(() => {
		const stored = loadDrafts();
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
		}
		return () => {
			live = false;
		};
	}, [openSaved]);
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
		const rest = drafts.filter((d) => d.id !== active.id);
		const list = rest.length > 0 ? rest : [newDraft()];
		// biome-ignore lint/suspicious/noUnnecessaryConditions: list is never empty, but its index type allows undefined
		commit(list, list[0]?.id ?? "");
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
			<div className="grid gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<OptionSelect
						aria-label="Draft"
						className="pointer-coarse:h-11! w-full max-sm:h-11! sm:w-72"
						onValueChange={select}
						options={drafts.map((d) => ({ label: draftLabel(d), value: d.id }))}
						value={active.id}
					/>
					<Button
						className={TOUCH_ROW}
						onClick={() => setStarting(true)}
						size="sm"
						variant="outline"
					>
						<PlusIcon data-icon="inline-start" />
						New
					</Button>
					<Button
						className={TOUCH_ROW}
						onClick={() =>
							add({
								...withNewIds(active.mission),
								name: `${active.mission.name} copy`,
							})
						}
						size="sm"
						variant="outline"
					>
						<CopyPlusIcon data-icon="inline-start" />
						Duplicate
					</Button>
					<Button
						aria-expanded={importing}
						className={TOUCH_ROW}
						onClick={() => setImporting((open) => !open)}
						size="sm"
						variant={importing ? "secondary" : "outline"}
					>
						<FileUpIcon data-icon="inline-start" />
						Import .pop
					</Button>
					<Button
						className={TOUCH_ROW}
						onClick={() => setBrowsing(true)}
						size="sm"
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
			<PresetTargetProvider mission={active.mission} onChange={update}>
				<MissionEditor
					key={active.id}
					mission={active.mission}
					onChange={update}
				/>
			</PresetTargetProvider>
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
