"use client";

import type { MapAdminFilter } from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Card } from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon, SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Num } from "@/components/core/num";
import { QueryView } from "@/components/site/query-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { NotLiveNote, QuietEmpty } from "./admin-bits";
import { MapAdminEditor } from "./map-admin-editor";
import { MapAdminList } from "./map-admin-list";
import { isRouteMissing } from "./map-admin-logic";
import { SAMPLE_MAP_LIST } from "./map-admin-sample";
import { useMapAdminList } from "./use-map-admin";

const FILTERS: { label: string; value: MapAdminFilter }[] = [
	{ label: "All", value: "all" },
	{ label: "To review", value: "review" },
	{ label: "No pictures", value: "nocover" },
	{ label: "Capture failed", value: "failed" },
];

const WIDE = "(min-width: 1024px)";

/**
 * Admin > Maps, map database part: pick a map on the left, review its
 * pictures, capture, rating and details on the right. While the API has no
 * /api/admin/maps routes it says so and stays out of the way.
 */
export function MapDbAdmin({ role }: { role: string }) {
	const [filter, setFilter] = useState<MapAdminFilter>("all");
	const [search, setSearch] = useState("");
	const q = useDebouncedValue(search, 300);
	const [selected, setSelected] = useState<string | null>(null);
	const editor = useRef<HTMLDivElement>(null);
	const searchBox = useRef<HTMLInputElement>(null);
	const list = useMapAdminList(filter, q);
	const first = list.data?.items[0]?.name ?? null;

	// Wide screens open the first map so the editor is never an empty half.
	useEffect(() => {
		if (!selected && first && window.matchMedia(WIDE).matches) {
			setSelected(first);
		}
	}, [first, selected]);

	const select = (name: string) => {
		setSelected(name);
		// On a phone the list makes way for the editor: move focus with it.
		if (!window.matchMedia(WIDE).matches) {
			requestAnimationFrame(() => editor.current?.focus());
		}
	};

	return (
		<Card
			aria-labelledby="map-db-title"
			className="gap-4 overflow-visible px-4"
			role="region"
		>
			<div className="space-y-1">
				<h2
					className="font-display font-extrabold text-xl uppercase"
					id="map-db-title"
				>
					Map database
				</h2>
				<p className="text-muted-foreground text-sm">
					Pictures from the capture rig, the details the map page shows, and its
					rating.
				</p>
			</div>
			{isRouteMissing(list.error) ? (
				<NotLiveNote>
					Pictures, details and ratings appear here once Engineering ships them.
					Requests and the newest maps below work as before.
				</NotLiveNote>
			) : (
				<div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
					<div
						className={cn(
							"space-y-3 lg:sticky lg:top-16 lg:self-start",
							selected && "hidden lg:block"
						)}
					>
						<div className="relative">
							<SearchIcon
								aria-hidden
								className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
							/>
							<Input
								aria-label="Search maps"
								className="pl-8"
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search maps"
								ref={searchBox}
								type="search"
								value={search}
							/>
						</div>
						<fieldset
							aria-label="Filter maps"
							className="flex min-w-0 flex-wrap gap-1.5"
						>
							{FILTERS.map((f) => {
								const count = list.data?.counts[f.value];
								const on = filter === f.value;
								return (
									<button
										aria-pressed={on}
										className={cn(
											"rounded-md px-2 py-1 font-medium text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
											on
												? "bg-primary text-primary-foreground"
												: "bg-tint hover:bg-tint-strong"
										)}
										key={f.value}
										onClick={() => setFilter(f.value)}
										type="button"
									>
										{f.label}
										{count === undefined ? null : (
											<span className="ml-1 tabular-nums opacity-75">
												<Num value={count} />
											</span>
										)}
									</button>
								);
							})}
						</fieldset>
						<div className="lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
							<ListBody
								list={list}
								onSelect={select}
								q={q}
								selected={selected}
							/>
						</div>
					</div>
					<div
						className="min-w-0 space-y-3 outline-none"
						ref={editor}
						tabIndex={-1}
					>
						{selected ? (
							<>
								<Button
									className="lg:hidden"
									onClick={() => {
										setSelected(null);
										requestAnimationFrame(() => searchBox.current?.focus());
									}}
									size="sm"
									variant="ghost"
								>
									<ArrowLeftIcon /> All maps
								</Button>
								<MapAdminEditor key={selected} name={selected} role={role} />
							</>
						) : (
							<QuietEmpty className="hidden lg:block">
								Pick a map to review its pictures and edit its details.
							</QuietEmpty>
						)}
					</div>
				</div>
			)}
		</Card>
	);
}

function ListBody({
	list,
	onSelect,
	q,
	selected,
}: {
	list: ReturnType<typeof useMapAdminList>;
	onSelect: (name: string) => void;
	q: string;
	selected: string | null;
}) {
	return (
		<QueryView
			data={list.data}
			empty={
				<QuietEmpty>
					{q.trim() ? `No map matches ${q.trim()}.` : "No maps here."}
				</QuietEmpty>
			}
			error={list.error}
			errorTitle="Couldn't load maps"
			isEmpty={(value) => value.items.length === 0}
			label="Loading maps"
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE_MAP_LIST}
		>
			{(value) => (
				<MapAdminList
					onSelect={onSelect}
					rows={value.items}
					selected={selected}
				/>
			)}
		</QueryView>
	);
}
