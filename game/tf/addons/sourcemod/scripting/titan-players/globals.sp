// titan-players: shared state.

#define C_DEFAULT "\x01"
#define C_WHITE "\x07FFFFFF"
#define C_GREY "\x07C8CBC2"
#define C_BLUE "\x074BDEFF"
#define C_GREEN "\x07CF7336"
#define C_GREEN2 "\x0764E765"
#define C_LIGHTYELLOW "\x07E0DA66"
#define C_RED "\x07FF4040"
#define CHAT_TAG "\x01\x07C8CBC2titan.tf |\x07FFFFFF"

/** Legacy FUNCOMMANDS_COOLDOWN (rank commands). */
#define FUN_COMMAND_COOLDOWN 5.0

bool g_bApi;
bool g_bIdleSystem;
/** tf2attributes is loaded (paint and unusual effect of the look report). */
bool g_bAttrib;

/** Per-player values cached from the snapshot (profile, social, wallet, stats). */
enum struct PlayerCache
{
	bool loaded;
	int level;           // shown level (since the last rebirth)
	float levelProgress;
	int score;           // lifetime XP
	int rebirths;        // profile.rebirth.count: the R mark
	int spentXp;         // profile.rebirth.spentXp: score that no longer counts for `level`
	int season;          // season.level, 0 = none yet (TitanLevel_ReadSeason)
	int rankGlobal;
	int rankNational;
	int rankGlobalTotal;
	int rankNationalTotal;
	int unread;
	float weeklyHours;
	bool weekly10;
	bool weekly25;
	bool weekly50;
	bool discordInvited;
	bool plus;
	bool showAds;        // profile.showAds: not Titan+, not under 18
	char credits[24]; // wallet cents as decimal text: never parsed into a cell (#816)
	int gems;
	int lucky;
	int kills;
	int assists;
	int deaths;
	int roundsWon;
	int robotKills;
	int robotAssists;
	int robotDeaths;
	char country[64];
	char userId[32];
}

PlayerCache g_Player[MAXPLAYERS + 1];

ConVar g_cvSiteUrl;
