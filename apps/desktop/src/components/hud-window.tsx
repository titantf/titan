// The window before a HUD moves into or out of TF2: what is checked, where it
// goes and which other one makes room. While Steam says TF2 is running the
// button waits, and it wakes up by itself when TF2 closes.
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { cn } from "cn";
import {
	ArrowLeftRightIcon,
	CheckIcon,
	InfoIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import type { HudPlan, PlanCheck } from "../lib/huds";
import { useKeepWindow } from "../lib/keep-window";
import { useTf2Running } from "../lib/queries";
import { ConfirmAction } from "./confirm-action";

const ICON: Record<PlanCheck["tone"], ReactNode> = {
	info: <InfoIcon className="text-muted-foreground" />,
	ok: <CheckIcon className="text-success" />,
	stop: <TriangleAlertIcon className="text-destructive" />,
	swap: <ArrowLeftRightIcon className="text-brand-text" />,
};

export function Check({ text, title, tone }: PlanCheck) {
	return (
		<li
			className={cn(
				"flex gap-3 rounded-2xl px-3.5 py-3 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
				tone === "stop" ? "bg-destructive/15" : "bg-foreground/[0.06]"
			)}
		>
			{ICON[tone]}
			<div className="min-w-0">
				<p className="break-words font-semibold text-sm">{title}</p>
				<p className="mt-0.5 break-words text-muted-foreground text-sm">
					{text}
				</p>
			</div>
		</li>
	);
}

/** `running`: null when Steam doesn't say. */
export function gameCheck(running: boolean | null | undefined): PlanCheck {
	if (running) {
		return {
			text: "Close it to go on. This window waits. If TF2 is closed already, start Steam once.",
			title: "TF2 is running",
			tone: "stop",
		};
	}
	return {
		text: "Files only change while the game is off.",
		title: running === false ? "TF2 is closed" : "Close TF2 first",
		tone: running === false ? "ok" : "info",
	};
}

export function HudWindow({
	onOpenChange,
	open,
	plan,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	plan: HudPlan;
}) {
	const waits = open && !plan.parked;
	const said = useTf2Running(waits).data;
	// It says that it waits while TF2 runs, so it has to be there afterwards.
	useKeepWindow(waits);
	const running = plan.parked ? false : said;
	const checks = plan.parked
		? plan.checks
		: [gameCheck(running), ...plan.checks];
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{plan.title}</AlertDialogTitle>
					<AlertDialogDescription>{plan.about}</AlertDialogDescription>
				</AlertDialogHeader>
				<ul className="space-y-2">
					{checks.map((check) => (
						<Check key={check.tone + check.title} {...check} />
					))}
				</ul>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<ConfirmAction
						disabled={running === true}
						onClick={plan.run}
						variant={plan.danger ? "destructive" : "default"}
					>
						{running ? "Waiting for TF2 to close" : plan.action}
					</ConfirmAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
