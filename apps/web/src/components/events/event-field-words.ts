// What a refused event form says: the field by the name it has on the form and
// what to do, never its name in the API ("serverIp: Invalid address").

const WORDS: Record<string, string> = {
	banner: "Banner: use a full link that starts with https://",
	boosts: "Bonuses: write the text of each bonus, or remove the empty one.",
	campaign: "Contracts: check the name, the tasks and the rewards.",
	challengeSetId: "Existing campaign: pick it again.",
	coHostIds: "Co-hosts: remove one, or pick them again.",
	contractIds: "Contracts: remove the one that is not right.",
	description: "Details: use at most 20,000 characters.",
	endAt:
		'To: pick a time after the start. For a whole day, turn on "All-day event".',
	hostId: "Host: pick the player again.",
	link: "Link: use a full link that starts with https://",
	repeatEnd: "End repeat: pick a last day after the start.",
	repeatInterval: "Repeat: pick it again.",
	serverIp: "Server IP: use an address and a port, such as 203.0.113.7:27015.",
	startAt: "From: pick a date and a time.",
	tags: "Tags: use up to 24 letters, numbers, spaces or _ . # & + - in each.",
	title: "Title: use 1 to 120 characters.",
};

/** One refused field of an event in words its host can act on. */
export const eventFieldProblem = (field: string): string =>
	(Object.hasOwn(WORDS, field) ? WORDS[field] : undefined) ??
	"Something on the form is not right. Check it and save it again.";
