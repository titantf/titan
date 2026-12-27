"use client";

// Put the sections of your profile in order (#1613): drag a row by its grip
// with a mouse or a finger, or press its move buttons. A dialog on a computer,
// a bottom sheet on a phone.
import {
	isDefaultSections,
	PROFILE_SECTION_TITLES,
	PROFILE_SECTIONS,
	PROFILE_SECTIONS_PATH,
	type ProfileSection,
	type ProfileSectionsSettings,
} from "@hype/contracts/profile-sections";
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
import { useMutation } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { errorMessage } from "@/components/core/use-settings";
import { type RowDrag, useRowDrag } from "@/hooks/use-row-drag";
import { api } from "@/lib/api-client";
import { moveItem } from "@/lib/mvm/reorder";
import { toast } from "@/lib/toast";

const TITLE = "Reorder sections";
const HELP =
	"Everyone who opens your profile sees this order. The Playing card stays first.";

const buttonId = (id: ProfileSection, way: "down" | "up") =>
	`section-${id}-${way}`;

function SectionRow({
	drag,
	empty,
	id,
	index,
	last,
	onGrab,
	onMove,
}: {
	/** Set while this row is held. */
	drag: RowDrag | null;
	/** Nothing to show in it now. */
	empty: boolean;
	id: ProfileSection;
	index: number;
	last: boolean;
	onGrab: ReturnType<ReturnType<typeof useRowDrag>["start"]>;
	onMove: (to: number) => void;
}) {
	const title = PROFILE_SECTION_TITLES[id];
	return (
		<li
			className={cn(
				"relative flex items-center gap-1 rounded-xl bg-muted py-1 pr-1.5 pl-1",
				drag && "z-10 shadow-lg"
			)}
			data-row={id}
			style={drag ? { transform: `translateY(${drag.dy}px)` } : undefined}
		>
			{/* The buttons beside it do the same by keyboard. */}
			<span
				aria-hidden="true"
				className="grid size-10 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing"
				onPointerDown={onGrab}
			>
				<GripVerticalIcon className="size-4" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate font-medium text-sm">{title}</span>
				{empty ? (
					<span className="block truncate text-muted-foreground text-xs">
						Hidden: nothing to show
					</span>
				) : null}
			</span>
			<Button
				aria-label={`Move ${title} up`}
				disabled={index === 0}
				id={buttonId(id, "up")}
				onClick={() => onMove(index - 1)}
				size="icon-sm"
				variant="ghost"
			>
				<ArrowUpIcon />
			</Button>
			<Button
				aria-label={`Move ${title} down`}
				disabled={last}
				id={buttonId(id, "down")}
				onClick={() => onMove(index + 1)}
				size="icon-sm"
				variant="ghost"
			>
				<ArrowDownIcon />
			</Button>
		</li>
	);
}

/** The sections in the order being arranged. */
function SectionList({
	empty,
	onChange,
	order,
}: {
	empty: readonly ProfileSection[];
	onChange: (order: ProfileSection[]) => void;
	order: readonly ProfileSection[];
}) {
	const list = useRef<HTMLUListElement>(null);
	const [said, setSaid] = useState("");
	const [focus, setFocus] = useState<string | null>(null);
	useEffect(() => {
		if (focus) {
			document.getElementById(focus)?.focus();
			setFocus(null);
		}
	}, [focus]);

	const move = (id: ProfileSection, to: number) => {
		onChange(moveItem(order, order.indexOf(id), to));
		setSaid(
			`${PROFILE_SECTION_TITLES[id]} moved to ${to + 1} of ${order.length}`
		);
	};
	const press = (id: ProfileSection, from: number, to: number) => {
		move(id, to);
		// At an end of the list the pressed button is off: focus the other one.
		if (to === 0) {
			setFocus(buttonId(id, "down"));
		} else if (to === order.length - 1) {
			setFocus(buttonId(id, "up"));
		} else {
			setFocus(buttonId(id, to < from ? "up" : "down"));
		}
	};
	const { drag, start } = useRowDrag(list, order, (id, to) => {
		const section = order.find((s) => s === id);
		if (section) {
			move(section, to);
		}
	});
	return (
		<>
			<ul className="relative grid gap-1.5" ref={list}>
				{order.map((id, index) => (
					<SectionRow
						drag={drag?.id === id ? drag : null}
						empty={empty.includes(id)}
						id={id}
						index={index}
						key={id}
						last={index === order.length - 1}
						onGrab={start(id)}
						onMove={(to) => press(id, index, to)}
					/>
				))}
				{typeof drag?.line === "number" ? (
					<li
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
						style={{ top: drag.line }}
					/>
				) : null}
			</ul>
			<p aria-live="polite" className="sr-only" role="status">
				{said}
			</p>
		</>
	);
}

export function ProfileSectionsEditor({
	empty,
	onOpenChange,
	open,
	order: saved,
}: {
	empty: readonly ProfileSection[];
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** The order the profile has now. */
	order: readonly ProfileSection[];
}) {
	const phone = useIsMobile();
	const router = useRouter();
	// What is being arranged; null: the saved order.
	const [draft, setDraft] = useState<ProfileSection[] | null>(null);
	// A closed editor forgets what was being arranged.
	useEffect(() => {
		if (!open) {
			setDraft(null);
		}
	}, [open]);
	const order = draft ?? saved;
	const save = useMutation({
		mutationFn: () =>
			api.put<ProfileSectionsSettings>(PROFILE_SECTIONS_PATH, {
				order: isDefaultSections(order) ? [] : order,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Section order saved");
			router.refresh();
			onOpenChange(false);
		},
	});

	const body = <SectionList empty={empty} onChange={setDraft} order={order} />;
	const footer = (
		<>
			<Button
				busy={save.isPending}
				disabled={isDefaultSections(order)}
				onClick={() => setDraft([...PROFILE_SECTIONS])}
				variant="ghost"
			>
				Reset to default
			</Button>
			<Button
				busy={save.isPending}
				disabled={order.every((id, i) => id === saved[i])}
				onClick={() => save.mutate()}
			>
				Save
			</Button>
		</>
	);

	if (phone) {
		return (
			<BottomSheet onOpenChange={onOpenChange} open={open} title={TITLE}>
				<SheetBody className="space-y-3 px-4 py-3">
					<p className="text-muted-foreground text-sm">{HELP}</p>
					{body}
				</SheetBody>
				<SheetFooter className="flex items-center justify-between gap-3 px-4">
					{footer}
				</SheetFooter>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-4 p-6 sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{TITLE}</DialogTitle>
					<DialogDescription>{HELP}</DialogDescription>
				</DialogHeader>
				<div
					className="-m-1 max-h-[min(36rem,65dvh)] overflow-y-auto overscroll-contain p-1"
					data-row-scroll=""
				>
					{body}
				</div>
				<div className="flex items-center justify-between gap-3">{footer}</div>
			</DialogContent>
		</Dialog>
	);
}
