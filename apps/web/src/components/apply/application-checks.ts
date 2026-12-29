import {
	APPLICATION_REQUIREMENTS,
	type Question,
	questionsOf,
} from "@hype/contracts/staff-application-questions";
import {
	isCandidatePosition,
	type StaffPosition,
} from "@hype/contracts/staff-applications";

const MISSING = "This field is required.";
const UNTICKED = "Tick this to apply.";

/** As the server wants it: a browser also takes "name@example". */
const EMAIL = /^[\w'+.-]+@(?:[a-z\d-]+\.)+[a-z]{2,}$/i;
/** The longest answers the server takes (routes/support/applications.ts). */
const LONGEST: Partial<Record<Question["kind"], number>> = {
	email: 200,
	url: 300,
};

/** What is wrong with the answer to one question, or null. */
function answerProblem(
	{ kind, optional }: Question,
	answer: string
): string | null {
	if (!answer) {
		return optional ? null : MISSING;
	}
	const longest = LONGEST[kind];
	if (longest && answer.length > longest) {
		return `Use at most ${longest} characters.`;
	}
	return kind === "email" && !EMAIL.test(answer)
		? "Enter a full email address (name@example.com)."
		: null;
}

/**
 * What the browser's own checks miss on the application form, by control id:
 * a requirement that is not ticked, an answer of only spaces (the server
 * trims it and turns it down), and an email address or a link that the server
 * does not take.
 */
export function applicationProblems(
	position: StaffPosition,
	values: Readonly<Record<string, string>>
): Record<string, string> {
	const problems: Record<string, string> = {};
	for (const [key] of APPLICATION_REQUIREMENTS[position]) {
		if (values[`req:${key}`] !== "yes") {
			problems[`req-${key}`] = UNTICKED;
		}
	}
	const listed = isCandidatePosition(position) && values.listed !== "no";
	if (listed && !values.pitch?.trim()) {
		problems["app-pitch"] = MISSING;
	}
	for (const question of questionsOf(position)) {
		const problem = answerProblem(question, values[question.key]?.trim() ?? "");
		if (problem) {
			problems[`app-${question.key}`] = problem;
		}
	}
	return problems;
}
