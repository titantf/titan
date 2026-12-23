"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Fragment,
	type ReactNode,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";

/** Whether the dialog may close: not while it saves, and not without asking. */
interface Guard {
	busy: boolean;
	dirty: boolean;
}

/** What an EditDialog gives the form in it. */
export interface EditDialogForm {
	guard: RefObject<Guard>;
	/** Closes; asks first when changes would be lost. */
	onCancel: () => void;
	/** Closes at once, after a save. */
	onSaved: () => void;
}

/** For the form: keeps its dialog told of what closing would cost. */
export function useEditGuard(
	guard: EditDialogForm["guard"],
	{ busy, dirty }: Guard
) {
	useEffect(() => {
		guard.current = { busy, dirty };
	}, [busy, dirty, guard]);
}

/**
 * The dialog a post or a comment is edited in, over the page it is on
 * (#1574; a bottom drawer on a phone). Each time it opens its form starts
 * anew. Closing it with changes asks first.
 */
export function EditDialog({
	children,
	description,
	kept,
	onOpenChange,
	open,
	title,
}: {
	children: (form: EditDialogForm) => ReactNode;
	description?: string;
	/** What stays as it was when the changes are dropped ("The post"). */
	kept: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	title: string;
}) {
	const guard = useRef<Guard>({ busy: false, dirty: false });
	const [asking, setAsking] = useState(false);
	const [round, setRound] = useState({ number: 0, open });
	if (round.open !== open) {
		setRound({ number: open ? round.number + 1 : round.number, open });
	}
	const close = () => {
		if (guard.current.busy) {
			return;
		}
		if (guard.current.dirty) {
			setAsking(true);
		} else {
			onOpenChange(false);
		}
	};
	return (
		<Dialog
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			open={open}
		>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description ? (
						<DialogDescription>{description}</DialogDescription>
					) : null}
				</DialogHeader>
				<Fragment key={round.number}>
					{children({
						guard,
						onCancel: close,
						onSaved: () => onOpenChange(false),
					})}
				</Fragment>
				<ConfirmDialog
					confirmLabel="Discard"
					description={`${kept} stays as it was before you opened it.`}
					destructive
					onConfirm={() => onOpenChange(false)}
					onOpenChange={setAsking}
					open={asking}
					title="Discard your changes?"
				/>
			</DialogContent>
		</Dialog>
	);
}
