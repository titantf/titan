import type {
	AvailableContract,
	ContractTask,
	MyContract,
} from "@hype/contracts/progression";
import type { UnifiedContract } from "../unified";
import { unifiedId } from "../unified";
import { contract } from "./shared";

/** The old board lives on the quests page. */
const BOARD_HREF = "/quests";

/**
 * Progress over a board contract's tasks: one task shows its own count, more
 * than one counts the finished tasks.
 */
export function taskProgress(tasks: ContractTask[]): {
	goal: number;
	objective: string | null;
	progress: number;
	unit?: string;
} {
	const [only] = tasks;
	if (tasks.length === 1 && only) {
		return {
			goal: Math.max(0, only.goal),
			objective: only.description || null,
			progress: only.progress,
		};
	}
	if (tasks.length === 0) {
		return { goal: 0, objective: null, progress: 0 };
	}
	return {
		goal: tasks.length,
		objective: null,
		progress: tasks.filter((t) => t.goal > 0 && t.progress >= t.goal).length,
		unit: "tasks",
	};
}

function objectiveOf(
	t: ReturnType<typeof taskProgress>,
	description: string | undefined,
	tasks: number,
	fallback: string
): string {
	return (
		t.objective ?? (description || (tasks > 1 ? `${tasks} tasks` : fallback))
	);
}

/** An offer on the old contract board. It is accepted in game, not here. */
export function fromAvailableContract(c: AvailableContract): UnifiedContract {
	const t = taskProgress(c.tasks);
	const soldOut = c.available <= 0;
	return contract({
		action: {
			kind: null,
			label: soldOut
				? "None left until the restock"
				: `${c.available} of ${c.maxQuantity} left. Accept in game`,
		},
		detailHref: BOARD_HREF,
		expiresAt: c.nextExpiresAt,
		goal: t.goal,
		id: unifiedId("board", c.id),
		objective: objectiveOf(t, c.description, c.tasks.length, c.name),
		progress: 0,
		source: "board",
		status: "available",
		title: c.name,
		...(t.unit ? { unit: t.unit } : {}),
	});
}

/** A board contract you accepted. */
export function fromMyContract(run: MyContract): UnifiedContract {
	const t = taskProgress(run.tasks);
	return contract({
		detailHref: BOARD_HREF,
		goal: t.goal,
		id: unifiedId("board", `mine-${run.id}`),
		objective: objectiveOf(
			t,
			run.contract?.description,
			run.tasks.length,
			"Contract"
		),
		progress: t.progress,
		source: "board",
		startsAt: run.acceptedAt,
		status: run.completed ? "done" : "active",
		title: run.contract?.name ?? "Contract",
		...(t.unit ? { unit: t.unit } : {}),
	});
}
