"use client";

// A select whose list loads when it is first needed. The code of the list (Base
// UI's Select, with what places it) is about 20 KB of a page's script, and most
// visits never open one. The page draws only the button, with the look and the
// name the real one has. Pointing at it or focusing it starts the download;
// pressing it puts the real select in its place, open and with the focus.
import { selectButtonClass } from "@hype/ui/lib/select-button-class";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	useRef,
	useState,
} from "react";

import { reportClientError } from "@/lib/client-errors";
import { reloadForNewBuild } from "@/lib/stale-build";
import { toast } from "@/lib/toast";

import type { SelectWithList as SelectWithListType } from "./select-with-list";

export interface SelectRow {
	/** What the row shows; its label when left out. */
	content?: ReactNode;
	label: string;
	value: string;
}

export interface OnDemandSelectProps {
	"aria-label"?: string | undefined;
	className?: string | undefined;
	/** What the button shows for the picked value. */
	face: ReactNode;
	id?: string | undefined;
	onChange: (value: string) => void;
	rows: readonly SelectRow[];
	size?: "sm" | "default" | undefined;
	value: string;
}

const loadList = () => import("./select-with-list");

const preload = () => {
	// The press asks again and says so when it fails.
	loadList().catch(() => undefined);
};

/** As Base UI's trigger says it while its list is closed. */
const CLOSED = {
	"aria-expanded": false,
	"aria-haspopup": "listbox",
	role: "combobox",
} as const;

function sayFailed(error: unknown) {
	if (reloadForNewBuild(error)) {
		return;
	}
	if (error instanceof Error) {
		reportClientError(error, window.location.pathname);
	}
	toast.error("The list did not load. Check your connection and try again.");
}

/** The keys that open a closed select; Enter and Space press the button. */
const opensList = (event: KeyboardEvent) =>
	event.key === "ArrowDown" || event.key === "ArrowUp";

export function OnDemandSelect(props: OnDemandSelectProps) {
	const { className, face, id, size = "default", value } = props;
	const button = useRef<HTMLButtonElement>(null);
	const [List, setList] = useState<typeof SelectWithListType | null>(null);
	const [touch, setTouch] = useState(false);
	const [waiting, setWaiting] = useState(false);

	const open = (byTouch: boolean) => {
		if (waiting) {
			return;
		}
		setWaiting(true);
		setTouch(byTouch);
		loadList().then(
			(loaded) => {
				setWaiting(false);
				// Safari does not focus a pressed button but what holds it (the
				// page's main part, a dialog), so that counts too. Focus anywhere
				// else: the player went on, so nothing opens.
				if (document.activeElement?.contains(button.current)) {
					setList(() => loaded.SelectWithList);
				}
			},
			(error: unknown) => {
				setWaiting(false);
				sayFailed(error);
			}
		);
	};

	if (List) {
		return <List {...props} touch={touch} />;
	}
	return (
		<button
			{...CLOSED}
			aria-busy={waiting || undefined}
			aria-label={props["aria-label"]}
			className={cn(selectButtonClass, className)}
			data-placeholder={value === "" ? "" : undefined}
			data-size={size}
			data-slot="select-trigger"
			id={id}
			onClick={(event: MouseEvent<HTMLButtonElement>) => {
				const { nativeEvent } = event;
				open(
					nativeEvent instanceof PointerEvent &&
						nativeEvent.pointerType === "touch"
				);
			}}
			onFocus={preload}
			onKeyDown={(event) => {
				if (opensList(event)) {
					event.preventDefault();
					open(false);
				}
			}}
			onPointerDown={preload}
			onPointerEnter={preload}
			ref={button}
			type="button"
		>
			<span className="flex-1 text-left" data-slot="select-value">
				{face}
			</span>
			<ChevronDownIcon
				aria-hidden
				className="pointer-events-none size-4 text-muted-foreground"
			/>
		</button>
	);
}
