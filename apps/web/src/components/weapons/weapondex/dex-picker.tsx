"use client";

import { Button } from "@hype/ui/components/button";
import {
	Command,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@hype/ui/components/command";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { selectButtonClass } from "@hype/ui/lib/select-button-class";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { FilterField } from "@/components/items/picker/facet-select";

import type { PickRow } from "./dex-list";

/**
 * A filter of the Weapondex with too many values for a menu (#4586): a list
 * with a search box, in a drawer on a phone. It only draws: its owner finds
 * the rows for what is typed. It looks like the menus of `ListBar` beside it.
 */
export function DexPicker({
	anyLabel,
	face,
	inDrawer,
	label,
	note,
	onOpen,
	onPick,
	onRetry,
	onText,
	rows,
	search,
	text,
	value,
}: {
	/** What "" is called ("All maps"). */
	anyLabel: string;
	/** What the button says. */
	face: string;
	inDrawer: boolean;
	label: string;
	/** Under the rows: that it loads, or that there are more. */
	note: string | null;
	onOpen: () => void;
	onPick: (id: string) => void;
	/** The rows did not load: asks again. */
	onRetry?: (() => void) | undefined;
	onText: (text: string) => void;
	rows: readonly PickRow[];
	/** The search box's hint. */
	search: string;
	text: string;
	value: string;
}) {
	const [open, setOpen] = useState(false);
	const change = (next: boolean) => {
		setOpen(next);
		if (next) {
			onText("");
			onOpen();
		}
	};
	const pick = (id: string) => {
		setOpen(false);
		if (id !== value) {
			onPick(id);
		}
	};
	return (
		<div className={inDrawer ? undefined : "min-w-36 max-w-60 flex-1"}>
			<FilterField label={label} show={inDrawer}>
				<PopoverSheet
					align="start"
					className="w-(--anchor-width) min-w-72 gap-0 p-0"
					label={
						<>
							<span className="min-w-0 flex-1 truncate text-left">{face}</span>
							<ChevronDownIcon
								aria-hidden="true"
								className="pointer-events-none size-4 text-muted-foreground"
							/>
						</>
					}
					onOpenChange={change}
					open={open}
					title={label}
					trigger={
						<button
							aria-label={`${label}: ${face}`}
							className={cn(selectButtonClass, "w-full min-w-0")}
							data-size="default"
							type="button"
						/>
					}
				>
					{(sheet) => (
						<Command
							className="min-h-0 flex-1 bg-transparent"
							label={label}
							shouldFilter={false}
						>
							<CommandInput
								aria-label={search}
								onValueChange={onText}
								placeholder={search}
								value={text}
							/>
							<CommandList
								className={
									sheet ? "max-h-none flex-1" : "max-h-[min(20rem,45dvh)]"
								}
								data-sheet-body=""
							>
								<CommandGroup>
									{text.trim() ? null : (
										<CommandItem
											data-checked={value === ""}
											onSelect={() => pick("")}
											value="any"
										>
											{anyLabel}
										</CommandItem>
									)}
									{rows.map((row) => (
										<CommandItem
											data-checked={row.id === value}
											key={row.id}
											onSelect={() => pick(row.id)}
											value={`row ${row.id}`}
										>
											<span className="wrap-anywhere min-w-0 flex-1">
												{row.name}
												{row.note ? (
													<span className="block text-muted-foreground text-xs">
														{row.note}
													</span>
												) : null}
											</span>
										</CommandItem>
									))}
								</CommandGroup>
								{note ? (
									<p
										className="px-4 py-3 text-muted-foreground text-sm"
										role="status"
									>
										{note}
									</p>
								) : null}
								{onRetry ? (
									<div className="px-4 pb-3">
										<Button onClick={onRetry} size="sm" variant="secondary">
											Retry
										</Button>
									</div>
								) : null}
							</CommandList>
						</Command>
					)}
				</PopoverSheet>
			</FilterField>
		</div>
	);
}
