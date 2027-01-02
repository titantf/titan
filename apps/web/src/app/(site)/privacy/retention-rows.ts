/** The table of the privacy page that says how long we keep each kind of data. */
export const RETENTION_ROWS: string[][] = [
	[
		"Sign-in sessions",
		"Deleted when they expire: 7 days, extended while you use the site; 2 hours for a sign-in from the in-game menu. Signing out ends a session.",
	],
	[
		"Device list",
		"Checked daily. An entry is deleted once its session has ended, and any entry older than 90 days is deleted unless you are still signed in on that device. This includes login history imported from the old site.",
	],
	[
		"IP address and country from joining a game server",
		"24 hours, inside the join record; the record itself is deleted after 30 days",
	],
	[
		"A banned IP address",
		"While the ban runs (a year at most) and 30 days after it ends. Only our admins can see it; game servers get a coded form.",
	],
	["Live presence on game servers", "90 days after you leave"],
	["What our anti-cheat noticed", "12 months after the last detection"],
	[
		"Chat lines",
		"The copy in the game event log: 14 days. The chat history: no automatic deletion today.",
	],
	[
		"App logs and error reports",
		"On our server: up to a fixed size, and about 2 more days once they are copied to our log storage. In that storage, at Microsoft Azure in Hong Kong: no automatic deletion today.",
	],
	["Web access log with your IP address", "14 days"],
	[
		"Analytics records",
		"No deletion period is set; they are kept without limit",
	],
	[
		"Database backups",
		"In Cloudflare R2, the encrypted daily backups are deleted after 14 days and the weekly ones after 56 days; it can take a day longer. The encrypted second copies in Hong Kong, the older copies and some copies on our server have no fixed deletion date today. Of the copies made automatically before each release, only the two newest stay.",
	],
	[
		"Support tickets, reports and appeals, with their replies",
		"Deleted 2 years after the ticket is closed. An open ticket with no reply from anyone for 12 months is closed. Nothing is deleted while you have an active ban or an open ticket.",
	],
	[
		"Staff applications and their votes",
		"Deleted 12 months after the application is decided. Applications still being decided stay.",
	],
	["Profile views", "30 days, then only daily totals"],
	[
		"Emails we sent you",
		"No automatic deletion today, neither for our record of them nor for the copy in useSend, which holds your address and the email. Deleting your account does not remove the copy in useSend; write to us to have it removed.",
	],
	[
		"Join and leave history, notifications, posts and other content, ban history, strikes, wallet history, payment records, the record of your welcome boost",
		"No automatic deletion today",
	],
];
