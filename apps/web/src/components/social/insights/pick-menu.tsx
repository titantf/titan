"use client";

// A small "Label ▾" menu that picks one of a few values (insights filters,
// reply sort, activity sort). A dropdown on a computer, a bottom sheet (half
// the screen at most) on a phone.
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { lazy, type ReactNode, useState } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { ROW_BUTTON, ROW_TEXT } from "@/components/social/action-row";
import { TAP_AREA } from "@/lib/tap-area";

const ROW =
	"flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none";

/* The computer's menu loads on the button's first press. */
const loadPopup = () => import("./pick-menu-popup");
const PickMenuPopup = lazy(() =>
	loadPopup().then((m) => ({ default: m.PickMenuPopup }))
);
const preloadPopup = preloadChunk(loadPopup);

export function PickMenu<T extends string>({
	title,
	value,
	labels,
	onChange,
	icon,
	className,
	align = "start",
	size = "xs",
}: {
	/** What is picked ("Sort replies"): the menu's heading and the button's name. */
	title: string;
	value: T;
	labels: Record<T, string>;
	onChange: (next: T) => void;
	icon?: ReactNode;
	className?: string;
	align?: "start" | "end";
	/** "row": as large as the buttons of a post's action row (#1415). */
	size?: "row" | "xs";
}) {
	const phone = useIsMobile();
	const [open, setOpen] = useState(false);
	const options = Object.keys(labels) as T[];
	const row = size === "row";
	const buttonProps = {
		"aria-label": `${title}: ${labels[value]}`,
		className: cn(
			row
				? cn(ROW_BUTTON, ROW_TEXT, "gap-1.5 px-2.5 text-foreground")
				: "gap-1 px-2 text-muted-foreground",
			TAP_AREA,
			className
		),
		size: row ? ("default" as const) : ("xs" as const),
		variant: "ghost" as const,
	};
	const face = (
		<>
			{icon}
			{labels[value]}
			<ChevronDownIcon className={row ? "size-4" : "size-3.5"} />
		</>
	);

	if (phone) {
		return (
			<>
				<Button
					{...buttonProps}
					aria-haspopup="dialog"
					onClick={() => setOpen(true)}
				>
					{face}
				</Button>
				<BottomSheet onOpenChange={setOpen} open={open} title={title}>
					<SheetBody className="px-2 pt-1 pb-4">
						<ul className="space-y-0.5">
							{options.map((option) => (
								<li key={option}>
									<button
										aria-pressed={option === value}
										className={ROW}
										onClick={() => {
											onChange(option);
											setOpen(false);
										}}
										type="button"
									>
										{labels[option]}
										{option === value ? (
											<CheckIcon aria-hidden className="size-4" />
										) : null}
									</button>
								</li>
							))}
						</ul>
					</SheetBody>
				</BottomSheet>
			</>
		);
	}

	const trigger = <Button {...buttonProps}>{face}</Button>;
	return (
		<LazyMenu
			popup={
				<PickMenuPopup
					align={align}
					onChange={(next) => onChange(next as T)}
					options={options.map((option) => ({
						label: labels[option],
						value: option,
					}))}
					title={title}
					trigger={trigger}
					value={value}
				/>
			}
			preload={preloadPopup}
			trigger={trigger}
		/>
	);
}
