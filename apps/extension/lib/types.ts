// Response shapes of the endpoints the popup and background worker read.
// Keep in sync with the server (switch to @hype/contracts/{core,servers}
// types once those modules land on main).

export interface Balances {
	/** Integer cents. */
	credits: number;
	gems: number;
	luckycoins: number;
	tickets: number;
	tokens: number;
}

export interface Me {
	balances: Balances;
	level: number;
	plus: boolean;
	profile: { avatar?: string; name?: string } | null;
	unreadNotifications: number;
	user: { image: string | null; name: string; steamId: string | null };
}

export interface NotificationSummary {
	unread: number;
}

export interface PlayerCount {
	ingame: number;
	servers: number;
	total: number;
	web: number;
}

export interface ServerView {
	address: string;
	alias: string;
	connectUrl: string;
	live: boolean;
	region: string;
	serverId: string;
	state: {
		hostname: string;
		/** Joining asks for a password. */
		locked: boolean;
		map: string;
		mapName: string;
		players: number;
		slots: number;
	} | null;
}
