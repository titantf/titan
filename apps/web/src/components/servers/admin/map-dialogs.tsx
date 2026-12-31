"use client";

import {
	MAP_NAME_RE,
	parseMapNames,
	type StaffBulkAddResult,
	type StaffMap,
} from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import {
	type QueryClient,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import type { NewMapItem } from "../types";
import { bulkAddMessage } from "./bulk-add-message";
import { mapEdit } from "./map-edit";
import { MapThumb } from "./map-library-card";
import type { MapFacts } from "./map-library-facts";
import { poolCatalogQuery } from "./map-pools/pool-queries";

export const MAPS_KEY = ["servers", "admin", "maps"] as const;

/** After a change: the library, and the maps the pools and the week offer. */
export function refreshMaps(queryClient: QueryClient) {
	queryClient.invalidateQueries({ queryKey: MAPS_KEY });
	queryClient.invalidateQueries({ queryKey: poolCatalogQuery.queryKey });
}

const NAME_RULE = "Letters, digits, _ . and - only, up to 128 characters.";
const SHOWN_INVALID = 8;

/** Paste map names, one per line; shows what will be sent before sending. */
export function AddMapsDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [text, setText] = useState("");
	const parsed = useMemo(() => parseMapNames(text), [text]);
	const form = useFormErrors();
	const add = useMutation({
		mutationFn: () =>
			api.post<StaffBulkAddResult>("/api/servers/admin/maps/bulk", {
				text: parsed.names.join("\n"),
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not add the maps")),
		onSuccess: (result) => {
			toast.success(bulkAddMessage(result, "map", "library"));
			setText("");
			onOpenChange(false);
			refreshMaps(queryClient);
		},
	});
	const ready = parsed.names.length;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => add.mutate(),
						() => ({
							"maps-bulk": ready === 0 ? "Type at least one map name." : null,
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>Add maps</DialogTitle>
						<DialogDescription>
							New maps show on the Maps page, dated today. Names already in the
							library are skipped.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="maps-bulk">Map names, one per line</FieldLabel>
						<Textarea
							className="max-h-64 tabular-nums"
							id="maps-bulk"
							onChange={(e) => {
								setText(e.target.value);
								form.clear("maps-bulk");
							}}
							placeholder={"mvm_ghost_town\ncp_dustbowl"}
							rows={6}
							spellCheck={false}
							value={text}
							{...form.invalid("maps-bulk")}
						/>
						{form.error("maps-bulk")}
						<FieldDescription>{NAME_RULE}</FieldDescription>
					</Field>
					{text.trim() ? (
						<div aria-live="polite" className="space-y-2 text-sm" role="status">
							<p className="rounded-lg bg-tint px-3 py-2">
								<span className="font-semibold tabular-nums">
									{countLabel(ready, "map name")}
								</span>{" "}
								ready to add
								{parsed.repeated > 0
									? `, ${countLabel(parsed.repeated, "repeated line")} left out`
									: ""}
								.
							</p>
							{parsed.invalid.length > 0 ? (
								<div className="rounded-lg bg-destructive/10 px-3 py-2">
									<p className="font-medium text-destructive">
										{parsed.invalid.length === 1
											? "1 line is not a map name and will be left out:"
											: `${parsed.invalid.length} lines are not map names and will be left out:`}
									</p>
									<ul className="mt-1 space-y-0.5 break-all">
										{parsed.invalid.slice(0, SHOWN_INVALID).map((line, n) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: the same bad line can be pasted twice
											<li key={`${n}-${line}`}>{line}</li>
										))}
										{parsed.invalid.length > SHOWN_INVALID ? (
											<li className="text-muted-foreground">
												and {parsed.invalid.length - SHOWN_INVALID} more
											</li>
										) : null}
									</ul>
								</div>
							) : null}
						</div>
					) : null}
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={add.isPending} type="submit">
							{ready > 0 ? `Add ${countLabel(ready, "map")}` : "Add maps"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

const isHttps = (value: string) => {
	try {
		return new URL(value).protocol === "https:";
	} catch {
		return false;
	}
};

/** Rename a map and set its picture, with a live preview. Mount with a fresh `key` per map. */
export function EditMapDialog({
	facts,
	map,
	open,
	onOpenChange,
}: {
	/** Null until they are loaded. */
	facts: MapFacts | null;
	map: NewMapItem;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [name, setName] = useState(map.map);
	const [url, setUrl] = useState(map.thumbnailUrl);
	const form = useFormErrors();
	const cleanName = name.trim();
	const cleanUrl = url.trim();
	// The preview waits for a pause in typing, so half an address is not fetched.
	const previewUrl = useDebouncedValue(cleanUrl, 300);
	const save = useMutation({
		mutationFn: (edit: NonNullable<ReturnType<typeof mapEdit>>) =>
			api.patch<StaffMap>(`/api/servers/admin/maps/${map.id}`, edit),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not save the map")),
		onSuccess: (saved) => {
			toast.success(`Saved ${saved.map}`);
			onOpenChange(false);
			refreshMaps(queryClient);
		},
	});
	const submit = () => {
		const edit = mapEdit(map, { map: cleanName, thumbnailUrl: cleanUrl });
		if (edit) {
			save.mutate(edit);
		} else {
			onOpenChange(false);
		}
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(submit, () => ({
						"map-name": MAP_NAME_RE.test(cleanName) ? null : NAME_RULE,
						"map-thumb":
							cleanUrl === "" || (isHttps(cleanUrl) && cleanUrl.length <= 500)
								? null
								: "Use a full https:// address, up to 500 characters.",
					}))}
				>
					<DialogHeader>
						<DialogTitle className="break-all leading-snug">
							Edit {map.map}
						</DialogTitle>
						<DialogDescription>
							The name and picture show on the Maps page.
						</DialogDescription>
						{facts?.kind ? (
							<p className="text-sm tabular-nums">{facts.kind}</p>
						) : null}
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="map-name">Map name</FieldLabel>
						<Input
							autoComplete="off"
							className="tabular-nums"
							id="map-name"
							maxLength={128}
							onChange={(e) => {
								setName(e.target.value);
								form.clear("map-name");
							}}
							spellCheck={false}
							value={name}
							{...form.invalid("map-name")}
						/>
						{form.error("map-name")}
					</Field>
					<Field>
						<FieldLabel htmlFor="map-thumb">Thumbnail</FieldLabel>
						<PictureField
							id="map-thumb"
							maxLength={500}
							onChange={(address) => {
								setUrl(address);
								form.clear("map-thumb");
							}}
							preview={false}
							type="text"
							value={url}
							{...form.invalid("map-thumb")}
						/>
						{form.error("map-thumb")}
						<FieldDescription>
							Links must be https. Leave it empty to show the block with the map
							prefix.
						</FieldDescription>
					</Field>
					<div className="space-y-1.5">
						<p className="font-medium text-sm">Preview</p>
						<MapThumb
							className="rounded-lg"
							map={cleanName || map.map}
							url={isHttps(previewUrl) ? previewUrl : ""}
						/>
						<p className="text-muted-foreground text-xs">
							If the address is not a picture, the block with the prefix shows
							instead.
						</p>
					</div>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							Save map
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
