// What is wrong with the numbers of a rules form (Auto seed, welcome boost),
// said with the limit. Pure, unit-tested in rule-problems.test.ts.

interface Issue {
	code?: string;
	maximum?: unknown;
	minimum?: unknown;
	path: readonly PropertyKey[];
}

function problem({ code, maximum, minimum }: Issue): string {
	if (code === "too_small" && minimum !== undefined) {
		return `Enter ${Number(minimum)} or more.`;
	}
	if (code === "too_big" && maximum !== undefined) {
		return `Enter ${Number(maximum)} or less.`;
	}
	return "Enter a whole number.";
}

/** The first problem of each field, by the field's key. */
export function ruleProblems(
	error: { issues: readonly Issue[] } | undefined
): Map<PropertyKey, string> {
	const problems = new Map<PropertyKey, string>();
	for (const issue of error?.issues ?? []) {
		const [key] = issue.path;
		if (key !== undefined && !problems.has(key)) {
			problems.set(key, problem(issue));
		}
	}
	return problems;
}
