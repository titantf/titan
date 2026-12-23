"use client";

// The featured stats picker (#963): choose up to six of your stats and put
// them in order for your profile hero. Move buttons reorder, so it works by
// keyboard and touch alike. A dialog on a computer, a sheet of half the
// screen on a phone. Opened from your own hero and from Settings > General.
import {
	FEATURED_STAT_GROUPS,
	FEATURED_STATS,
	FEATURED_STATS_MAX,
	FEATURED_STATS_PATH,
	type FeaturedStatKey,
	type FeaturedStatsSettings,
	featuredStatDef,
} from "@hype/contracts/featured-stats";
import {
	BottomSheet,
	SheetBody,
	SheetFooter,
} from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CheckIcon,
	LockIcon,
	PlusIcon,
	XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { errorMessage } from "@/components/core/use-settings";
import {
	FeaturedStatIcon,
	FeaturedValue,
	featuredStatsKey,
} from "@/components/social/featured-stats";
import {
	FEATURED_GLYPH,
	GROUP_TONE,
	StatIcon,
} from "@/components/stats/stat-icon";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { featuredSettingsKey } from "./featured-stats-keys";
import { FeaturedStatsPrivacy } from "./featured-stats-privacy";

export function useFeaturedStatsSettings(enabled = true) {
	return useQuery({
		enabled,
		queryFn: () => api.get<FeaturedStatsSettings>(FEATURED_STATS_PATH),
		queryKey: featuredSettingsKey,
		staleTime: 60_000,
	});
}

/**
 * What the picker opens on: the saved choice less what privacy now hides, or
 * what the hero shows now.
 */
function startOf(data: FeaturedStatsSettings): FeaturedStatKey[] {
	const saved = data.stats.filter((key) => !data.locked.includes(key));
	return saved.length > 0 ? saved : data.view.tiles.map(({ key }) => key);
}

const same = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((key, i) => key === b[i]);

const labelOf = (key: FeaturedStatKey) => featuredStatDef(key)?.label ?? key;

function Value({
	data,
	statKey,
}: {
	data: FeaturedStatsSettings;
	statKey: FeaturedStatKey;
}) {
	const value = data.values[statKey];
	const def = featuredStatDef(statKey);
	if (typeof value !== "number" || !def) {
		return <span className="text-muted-foreground">None yet</span>;
	}
	return <FeaturedValue unit={def.unit} value={value} />;
}

/** A stat's icon on its chip, in its group's colour (#1204). */
function PickIcon({
	data,
	statKey,
}: {
	data: FeaturedStatsSettings;
	statKey: FeaturedStatKey;
}) {
	const group = featuredStatDef(statKey)?.group ?? "Career";
	return (
		<StatIcon
			className="size-7"
			glyph={FEATURED_GLYPH[statKey] ?? "achievements"}
			tone={GROUP_TONE[group]}
		>
			<FeaturedStatIcon
				className="size-4"
				statKey={statKey}
				value={data.values[statKey] ?? undefined}
			/>
		</StatIcon>
	);
}

/** The picked stats in order, each with move and remove buttons. */
function Chosen({
	data,
	keys,
	onChange,
}: {
	data: FeaturedStatsSettings;
	keys: FeaturedStatKey[];
	onChange: (keys: FeaturedStatKey[], said: string, focus?: string) => void;
}) {
	const move = (from: number, to: number) => {
		const next = [...keys];
		const [key] = next.splice(from, 1);
		if (!key) {
			return;
		}
		next.splice(to, 0, key);
		const dir = to < from ? "up" : "down";
		// At the end of the list that button is off: keep focus on the other.
		const edge = to === 0 || to === keys.length - 1;
		const opposite = dir === "up" ? "down" : "up";
		onChange(
			next,
			`${labelOf(key)} moved to ${to + 1} of ${keys.length}`,
			`featured-${key}-${edge ? opposite : dir}`
		);
	};
	if (keys.length === 0) {
		return (
			<p className="rounded-xl bg-tint px-3 py-4 text-center text-muted-foreground text-sm">
				Nothing picked: your profile shows the default set.
			</p>
		);
	}
	return (
		<ol aria-label="Your featured stats, in order" className="space-y-1.5">
			{keys.map((key, i) => (
				<li
					className="flex items-center gap-2 rounded-xl bg-muted py-1.5 pr-1.5 pl-3"
					key={key}
				>
					<span className="w-4 shrink-0 text-muted-foreground text-xs tabular-nums">
						{i + 1}
					</span>
					<PickIcon data={data} statKey={key} />
					<span className="min-w-0 flex-1">
						<span className="block truncate font-medium text-sm">
							{labelOf(key)}
						</span>
						<span className="block truncate text-muted-foreground text-xs tabular-nums">
							<Value data={data} statKey={key} />
						</span>
					</span>
					<Button
						aria-label={`Move ${labelOf(key)} up`}
						disabled={i === 0}
						id={`featured-${key}-up`}
						onClick={() => move(i, i - 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowUpIcon />
					</Button>
					<Button
						aria-label={`Move ${labelOf(key)} down`}
						disabled={i === keys.length - 1}
						id={`featured-${key}-down`}
						onClick={() => move(i, i + 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowDownIcon />
					</Button>
					<Button
						aria-label={`Remove ${labelOf(key)}`}
						onClick={() =>
							onChange(
								keys.filter((k) => k !== key),
								`${labelOf(key)} removed`
							)
						}
						size="icon-sm"
						variant="ghost"
					>
						<XIcon />
					</Button>
				</li>
			))}
		</ol>
	);
}

/** Every stat, by group: press one to add it to the end, again to take it off. */
function Choices({
	data,
	keys,
	onToggle,
}: {
	data: FeaturedStatsSettings;
	keys: FeaturedStatKey[];
	onToggle: (key: FeaturedStatKey) => void;
}) {
	const full = keys.length >= FEATURED_STATS_MAX;
	return (
		<div className="space-y-4">
			{FEATURED_STAT_GROUPS.map((group) => (
				<section aria-label={group} key={group}>
					<h3 className="mb-1.5 font-semibold text-muted-foreground text-xs">
						{group}
					</h3>
					<ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
						{FEATURED_STATS.filter((stat) => stat.group === group).map(
							(stat) => {
								const picked = keys.includes(stat.key);
								const locked = data.locked.includes(stat.key);
								const none = typeof data.values[stat.key] !== "number";
								const off = !picked && (full || locked || none);
								return (
									<li className="min-w-0" key={stat.key}>
										<button
											aria-pressed={picked}
											className={cn(
												"flex w-full min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
												picked
													? "bg-muted ring-1 ring-foreground"
													: "bg-tint hover:bg-tint-strong disabled:hover:bg-tint"
											)}
											disabled={off}
											onClick={() => onToggle(stat.key)}
											type="button"
										>
											<PickIcon data={data} statKey={stat.key} />
											<span className="min-w-0 flex-1">
												<span className="block truncate font-medium text-sm">
													{stat.label}
												</span>
												<span className="block truncate text-muted-foreground text-xs tabular-nums">
													{locked ? (
														"Hidden by your privacy settings"
													) : (
														<Value data={data} statKey={stat.key} />
													)}
												</span>
											</span>
											{picked ? (
												<CheckIcon
													aria-hidden="true"
													className="size-4 shrink-0"
												/>
											) : null}
											{!picked && locked ? (
												<LockIcon
													aria-hidden="true"
													className="size-4 shrink-0"
												/>
											) : null}
											{off || picked || locked ? null : (
												<PlusIcon
													aria-hidden="true"
													className="size-4 shrink-0"
												/>
											)}
										</button>
									</li>
								);
							}
						)}
					</ul>
				</section>
			))}
		</div>
	);
}

export function FeaturedStatsPicker({
	onOpenChange,
	open,
	steamId,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** Your own SteamID64: the hero's tiles update as soon as it saves. */
	steamId: string;
}) {
	const phone = useIsMobile();
	const queryClient = useQueryClient();
	const settings = useFeaturedStatsSettings(open);
	// What is being arranged; null: the saved choice.
	const [draft, setDraft] = useState<FeaturedStatKey[] | null>(null);
	const [said, setSaid] = useState("");
	const [focus, setFocus] = useState<string | null>(null);
	// The stats a privacy setting hid when it was changed here: its switch
	// stays, to turn it back on.
	const [held, setHeld] = useState<FeaturedStatKey[]>([]);

	useEffect(() => {
		if (focus) {
			document.getElementById(focus)?.focus();
			setFocus(null);
		}
	}, [focus]);

	const close = (next: boolean) => {
		if (!next) {
			setDraft(null);
			setSaid("");
			setHeld([]);
		}
		onOpenChange(next);
	};
	const save = useMutation({
		mutationFn: (stats: FeaturedStatKey[]) =>
			api.put<FeaturedStatsSettings>(FEATURED_STATS_PATH, { stats }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (saved) => {
			queryClient.setQueryData(featuredSettingsKey, saved);
			queryClient.setQueryData(featuredStatsKey(steamId), saved.view);
			toast.success("Featured stats saved");
			close(false);
		},
	});

	const { data } = settings;
	const start = data ? startOf(data) : [];
	const locked = data?.locked ?? [];
	const hidden = locked.length > 0 ? locked : held;
	const keys = (draft ?? start).filter((key) => !locked.includes(key));
	const change = (next: FeaturedStatKey[], text: string, at?: string) => {
		setDraft(next);
		setSaid(text);
		setFocus(at ?? null);
	};
	const toggle = (key: FeaturedStatKey) => {
		if (keys.includes(key)) {
			change(
				keys.filter((k) => k !== key),
				`${labelOf(key)} removed`
			);
			return;
		}
		const at = `${keys.length + 1} of ${FEATURED_STATS_MAX}`;
		change([...keys, key], `${labelOf(key)} added, ${at}`);
	};
	const changed = data ? !same(keys, start) : false;

	let body = (
		<p
			aria-busy="true"
			className="py-6 text-center text-muted-foreground text-sm"
		>
			Loading your stats…
		</p>
	);
	if (settings.isError) {
		body = (
			<div className="space-y-3 py-6 text-center">
				<p className="text-muted-foreground text-sm">
					Your stats could not be loaded.
				</p>
				<Button onClick={() => settings.refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	} else if (data) {
		body = (
			<div className="space-y-5">
				<Chosen data={data} keys={keys} onChange={change} />
				{hidden.length > 0 ? (
					<FeaturedStatsPrivacy
						keys={hidden}
						locked={locked.length > 0}
						onChange={() => setHeld(hidden)}
						steamId={steamId}
					/>
				) : null}
				<Choices data={data} keys={keys} onToggle={toggle} />
				<p aria-live="polite" className="sr-only" role="status">
					{said}
				</p>
			</div>
		);
	}

	const busy = save.isPending || !data;
	const footer = (
		<>
			<span className="text-muted-foreground text-sm tabular-nums">
				{keys.length} of {FEATURED_STATS_MAX}
			</span>
			<span className="flex gap-2">
				<Button
					disabled={busy || (data?.stats.length ?? 0) === 0}
					onClick={() => save.mutate([])}
					title="Show the default set"
					variant="ghost"
				>
					Use default
				</Button>
				<Button
					disabled={busy || !changed || keys.length === 0}
					onClick={() => save.mutate(keys)}
				>
					Save
				</Button>
			</span>
		</>
	);

	if (phone) {
		return (
			<BottomSheet onOpenChange={close} open={open} title="Featured stats">
				<SheetBody className="px-4 py-3">{body}</SheetBody>
				<SheetFooter className="flex items-center justify-between gap-3 px-4">
					{footer}
				</SheetFooter>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={close} open={open}>
			<DialogContent className="gap-4 p-6 sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Featured stats</DialogTitle>
					<DialogDescription>
						Pick up to {FEATURED_STATS_MAX} for your profile, in the order they
						show. The first three show when someone hovers your name.
					</DialogDescription>
				</DialogHeader>
				<div className="-m-1 max-h-[min(32rem,65dvh)] overflow-y-auto overscroll-contain p-1">
					{body}
				</div>
				<div className="flex items-center justify-between gap-3">{footer}</div>
			</DialogContent>
		</Dialog>
	);
}
