import type {
	ArticleStatus,
	InvoiceStatus,
	ServerStatus,
} from "@hype/contracts/support";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";

type Tone = "positive" | "info" | "warning" | "negative" | "muted";

const DOT: Record<Tone, string> = {
	info: "bg-sky-500",
	muted: "bg-muted-foreground/50",
	negative: "bg-destructive",
	positive: "bg-success",
	warning: "bg-warning",
};

export function StatusBadge({
	label,
	tone,
	className,
}: {
	label: string;
	tone: Tone;
	className?: string;
}) {
	return (
		<Badge className={cn("gap-1.5 font-normal", className)} variant="outline">
			<span className={cn("size-1.5 rounded-full", DOT[tone])} />
			{label}
		</Badge>
	);
}

/** Ticket status: 0 Closed, 1 Open, 2 Support Reply, 3 User Reply. */
export function TicketStatusBadge({
	status,
	label,
}: {
	status: number;
	label?: string;
}) {
	const tones: Record<number, [Tone, string]> = {
		0: ["muted", "Closed"],
		1: ["positive", "Open"],
		2: ["info", "Support Reply"],
		3: ["warning", "User Reply"],
	};
	const [tone, fallback] = tones[status] ?? tones[0] ?? ["muted", "Closed"];
	return <StatusBadge label={label ?? fallback} tone={tone} />;
}

const SERVER: Record<ServerStatus, [Tone, string]> = {
	active: ["positive", "Active"],
	cancelled: ["negative", "Cancelled"],
	expired: ["muted", "Expired"],
	pending_cancellation: ["warning", "Pending Cancellation"],
	pending_payment: ["warning", "Pending Payment"],
	pending_setup: ["info", "Pending Setup"],
};

export function ServerStatusBadge({ status }: { status: ServerStatus }) {
	const [tone, label] = SERVER[status] ?? ["muted", status];
	return <StatusBadge label={label} tone={tone} />;
}

const INVOICE: Record<InvoiceStatus, [Tone, string]> = {
	cancelled: ["negative", "Cancelled"],
	expired: ["muted", "Expired"],
	paid: ["positive", "Paid"],
	pending_payment: ["warning", "Pending Payment"],
	pending_setup: ["info", "Pending Setup"],
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
	const [tone, label] = INVOICE[status] ?? ["muted", status];
	return <StatusBadge label={label} tone={tone} />;
}

/** Row state on a server page: Paid / Expired / Due. */
export function InvoiceStateBadge({
	state,
}: {
	state: "paid" | "expired" | "due";
}) {
	if (state === "paid") {
		return <StatusBadge label="Paid" tone="positive" />;
	}
	return state === "due" ? (
		<StatusBadge label="Due" tone="warning" />
	) : (
		<StatusBadge label="Expired" tone="muted" />
	);
}

export function ArticleStatusBadge({ status }: { status: ArticleStatus }) {
	if (status === "pending") {
		return <StatusBadge label="Pending review" tone="warning" />;
	}
	return status === "rejected" ? (
		<StatusBadge label="Rejected" tone="negative" />
	) : (
		<StatusBadge label="Published" tone="positive" />
	);
}
