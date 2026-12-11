"use client";

import type { ContentReportType } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { FlagIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { TriggerElement } from "@/components/core/lazy-dialog";
import {
	preloadChunk,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "@/components/core/lazy-dialog";

import { REPORT_LABEL } from "./report-content";

export type { ContentReportType } from "@hype/contracts/support";
export { REPORT_REASON_MAX } from "./report-content";

const loadView = () => import("./report-content-view");

/* The dialog's code loads on first open (see core/lazy-dialog.tsx). */
const ReportContentView = dynamic(
	() => loadView().then((m) => m.ReportContentView),
	{ ssr: false }
);

/**
 * Report button + dialog for posts, comments and forum threads (legacy
 * report_post / report_comment / report_forum_comment / report_thread.php).
 * The single report dialog for every package:
 *
 * - uncontrolled with a default flag button: `<ReportContentDialog targetId={id} type="post" />`
 * - custom trigger: `<ReportContentDialog trigger={<Button … />} …><FlagIcon /></ReportContentDialog>`
 * - controlled (e.g. opened from a dropdown menu): pass `open` + `onOpenChange`; no trigger is rendered.
 */
export function ReportContentDialog({
	type,
	targetId,
	trigger,
	children,
	open,
	onOpenChange,
}: {
	type: ContentReportType;
	targetId: string;
	trigger?: TriggerElement;
	children?: ReactNode;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const { isOpen, mounted, setOpen } = useLazyDialogState(open, onOpenChange);
	const controlled = open !== undefined;
	const label = REPORT_LABEL[type];
	const opener = useLazyDialogTrigger({
		children: trigger
			? children
			: (children ?? (
					<>
						<FlagIcon /> Report
					</>
				)),
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadView),
		trigger: controlled
			? undefined
			: (trigger ?? (
					<Button aria-label={`Report ${label}`} size="xs" variant="ghost" />
				)),
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<ReportContentView
					finalFocus={controlled ? undefined : opener.ref}
					open={isOpen}
					setOpen={setOpen}
					targetId={targetId}
					type={type}
				/>
			) : null}
		</>
	);
}
