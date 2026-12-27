// titan-chat: shared state.

#define CHAT_AFK_TAG "AFK | " // titan-players/idle.sp AFK_PREFIX
#define CHAT_MAX_MESSAGE 256
#define CHAT_MAX_FORMATTED 512
#define CHAT_MAX_NAME 192
// Bytes a rainbow line leaves free for the names the API draws into it (#168).
#define CHAT_MENTION_ROOM 48
#define NAME_TAG_MAX 160 // a name tag with its colour codes (nametags.sp, #1139)
#define NAME_TAG_GRADIENT_MAX 80 // "<sweep|pulse> <seconds> <RRGGBB>...", up to 8 stops (#1357)

/** Chat prefix choices (legacy settings `leveltiers` / `iChatPrefix`): -1 off, 0 random, 1..32. */
#define CHAT_PREFIX_OFF -1
#define CHAT_PREFIX_RANDOM 0
#define CHAT_PREFIX_LEVEL_TIER 1
#define CHAT_PREFIX_MAX 32

/** Legacy colours (morecolors titan palette). */
#define C_DEFAULT "\x01"
#define C_WHITE "\x07FFFFFF"
#define C_GREY "\x07C8CBC2"
#define C_BLUE "\x074BDEFF"
#define C_GREEN "\x07CF7336"
#define C_GREEN2 "\x0764E765"
#define C_LIGHTYELLOW "\x07E0DA66"
#define C_YELLOW "\x07FFA600"
#define C_RED "\x07FF4040"
#define C_PINK "\x07EF4293"
#define C_TEAM_RED "\x07B8383B"
#define C_TEAM_BLU "\x075885A2"
#define C_SPONSOR "\x07F47FFF"
#define CHAT_TAG "\x01\x07C8CBC2titan.tf |\x07FFFFFF"
/**
 * The Titan+ chat tag (prefix 21, #1342): "Titan+" swept from light to deep
 * pink, the site's gradient heart (contracts/role-marks.ts) one colour a letter.
 */
#define CHAT_PLUS_TAG "\x07FF8AC6T\x07F971B8i\x07F45AAAt\x07EF4293a\x07E33383n\x07D6246F+"
/** The Contributor chat tag (prefix 26, #814): the teal of the Contributor diamond. */
#define CHAT_CONTRIBUTOR_TAG "\x070D9488Contributor"
/** Birthday badge before the name: "Birthday" swept through the site's accent colours (amber, pink, violet, cyan). */
#define CHAT_BIRTHDAY_TAG "\x07F5B754Bi\x07F7559Art\x078A7CF8hd\x075EE3F2ay "

bool g_bApi;
// Seconds between two flush requests for in-game chat lines (say.sp).
#define CHAT_FLUSH_SECONDS 2.0
float g_fLastChatFlush;
Handle g_hChatFlush;
bool g_bBaseComm;
// Anti-spam gag (say.sp): its length, and the engine time it ends (Chat_IsGagged).
#define CHAT_SPAM_GAG_SECONDS 20.0
float g_fSpamGagUntil[MAXPLAYERS + 1];

/** Per-player values the chat needs, cached from the snapshot on load/update (never read on a hot path). */
enum struct ChatCache
{
	bool loaded;
	int level;         // shown level (since the last rebirth)
	int season;        // season.level, 0 = none yet (TitanLevel_ReadSeason)
	int score;
	int rankGlobal;
	int rankNational;
	int dollars;       // whole wallet dollars, from the decimal text (#816)
	int gems;
	int kills;
	int assists;
	int deaths;
	int roundsWon;
	int robotKills;
	int robotAssists;
	int robotDeaths;
	int dodgeballSr;
	int dodgeballSpeed;
	bool spoiler;
	bool plus;
	bool birthday;     // profile.birthday: today is their birthday (their own time zone)
	// profile.chatIcons (adminbadge.sp, #1241, #1342) as colour codes ("" = none), never a level (#1308):
	// the staff star, the Titan+ heart and the Contributor diamond
	char staffIcon[24];
	char plusIcon[24];
	char contributorIcon[24];
	bool contributor;  // profile.contributor: may wear the Contributor prefix (#814)
	// profile.adminBadge (adminbadge.sp, #1164): admin XP rank of staff ("" = none) and level (!adminlevel only)
	char adminRank[16];
	char adminRankName[24];
	int adminLevel;
	char country[64];
	// profile.name / profile.username: the titan.tf display name and handle (@mentions find a player by either)
	char siteName[MAX_NAME_LENGTH];
	char username[MAX_NAME_LENGTH];
	char youtube[64];
	char twitch[64];
	char chatDye[16];
	char nameDyeRed[16];
	char nameDyeBlu[16];
	// Name tags (nametags.sp): `nametag` before the name, `nametagpost` after it.
	// The tag with its colour switches, and its words alone (#1139).
	char frontTag[NAME_TAG_MAX];
	char frontTagPlain[64];
	char frontTagColor[16];
	// A gradient spec (#1343, #1357: a gradient or painted tag), "" for one colour: nametags.sp
	char frontTagGradient[NAME_TAG_GRADIENT_MAX];
	char backTag[NAME_TAG_MAX];
	char backTagPlain[64];
	char backTagColor[16];
	char backTagGradient[NAME_TAG_GRADIENT_MAX];
	char customTag[64];
	char customTagColor[16];
	// the Titan+ tag of one team (custom-tag.sp, #369), "" = the shared one above
	char customTagRed[64];
	char customTagRedColor[16];
	char customTagBlu[64];
	char customTagBluColor[16];
	// text items (include/titan/item-effects.inc), "" when none may show
	char divider[16];
	char dividerColor[TITAN_FX_COLOR_LEN];
	char deadTag[48];
	char deadTagColor[TITAN_FX_COLOR_LEN];
	char specTag[48];
	char specTagColor[TITAN_FX_COLOR_LEN];
	// settings
	int prefix;
	// The earned prefixes 27..32 (social.prefixes, #814): the text and colour of the chosen one, "" when the player has none
	char ownPrefix[64];
	char ownPrefixColor[8];
	char prefixColor[8]; // plus.chatPrefixColor (Titan+): one colour for the whole prefix, "" = its own
	// plus.chatRainbow* (Titan+, #168): that part of the chat line in rainbow colours
	bool rainbowTag;
	bool rainbowName;
	bool rainbowMessage;
	bool shortPrefix;
	bool globalChat;
	bool hideChat;
	bool tips;
	bool botChat;
	bool bubbles;
	bool voiceChat;
}

ChatCache g_Cache[MAXPLAYERS + 1];

/** SteamID64 of the current startup sponsor of this server (bootstrap `sponsor.steamId`). */
char g_sSponsorSteamId[24];
