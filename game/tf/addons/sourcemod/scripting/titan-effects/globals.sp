// titan-effects: shared state and small helpers.

#define C_DEFAULT "\x01"
#define C_WHITE "\x07FFFFFF"
#define C_RED "\x07FF4040"
#define CHAT_TAG "\x01\x07C8CBC2titan.tf |\x07FFFFFF"

#define EFFECT_SLOTS 8
#define EFFECT_FN_LEN 128
#define EFFECT_NAME_LEN 128

#define EMOTE_DUMMY_MODEL "models/empty.mdl"
#define EMOTE_SPRITE_DIR "materials/Titan2/Content/Items/emote/"
#define SOUND_SPRAY "misc/hologram_start.wav"

/**
 * Shown instead of a voice item when the player cannot hear it (#559). The old
 * text sent players to the retired content distributor and told players who
 * turned the sounds off on purpose that they had not installed them.
 */
#define MSG_CONTENT_OUTDATED "You can't hear %s yet: a content update is out. Get it in game with custom downloads allowed, or with Titan Launcher, then turn Custom Item Sounds on again at titan.tf/settings/game."
#define MSG_CONTENT_MISSING "You can't hear %s because Custom Item Sounds are off. Turn them on at titan.tf/settings/game."

bool g_bApi;
bool g_bIdleSystem;         // idlesystem is loaded

/** Sound/visibility settings of a viewer (`settings` section, cached; read in hooks). */
enum struct ViewerSettings
{
	bool mute;
	bool installed;
	bool itemNotifications;
	bool hideSprays;
	bool lowPerformance;      // sees no trails (titan/lowperf.inc)
	bool choseLowPerformance; // sees no Backblings: theirs is the choice, not outdated content (#7005)
	bool contentOff;          // sees no emotes: outdated content (#1442)
	bool seasonalMusic;       // TF2's holiday music in spawn rooms (#162)
	bool entranceThemes;      // hears the themes of players who join (#303)
	bool roundStartMusic;     // hears a random player's music when a round starts (#305)
	bool roundEndMusic;       // hears the REMs of others when a round ends (#5068)
	bool music;               // Server Music: every track Titan plays (#218)
	bool mentionSounds;       // hears a sound when somebody mentions them (#2013)
	float mentionVolume;      // of that sound, on top of `volume`
	float volume;
}

ViewerSettings g_Settings[MAXPLAYERS + 1];

/* Equipped effect items of the active preset (`loadout` section, cached). "" = empty slot. */
char g_sEmote[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_FN_LEN];
char g_sEmoteLabel[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_NAME_LEN];
char g_sSpray[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_FN_LEN];
char g_sSprayLabel[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_NAME_LEN];
char g_sBattleCall[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_FN_LEN];
char g_sBattleCallLabel[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_NAME_LEN];
char g_sRem[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_FN_LEN];
char g_sRemName[MAXPLAYERS + 1][EFFECT_SLOTS][EFFECT_NAME_LEN];
char g_sRemQuality[MAXPLAYERS + 1][EFFECT_SLOTS][32];
char g_sMedicCry[MAXPLAYERS + 1][EFFECT_FN_LEN];
/** File name of the mention sound (mentionsound.sp), "" until the settings are here. */
char g_sMentionSound[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sTaunt[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sUbercharge[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sDeathCry[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sTrail[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
/** The entity of the trail, of the backbling and of a disguised Spy's copied trail. */
int g_iTrail[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
int g_iBackblingRef[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
int g_iTrailCopy[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** The longest paint: a mode, the seconds and 8 colours. */
#define PAINT_SPEC_LEN 80
/** The paint of each of the three (paint.sp, #309), "" without one. */
char g_sTrailPaint[MAXPLAYERS + 1][PAINT_SPEC_LEN];
char g_sBackblingPaint[MAXPLAYERS + 1][PAINT_SPEC_LEN];
char g_sTrailPaintCopied[MAXPLAYERS + 1][PAINT_SPEC_LEN];
char g_sAfkSprite[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sDispenserTheme[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fDispenserLength[MAXPLAYERS + 1];
char g_sDispenserName[MAXPLAYERS + 1][EFFECT_NAME_LEN];
char g_sDispenserQuality[MAXPLAYERS + 1][32];
char g_sSpawnMusic[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fSpawnMusicLength[MAXPLAYERS + 1];
char g_sSpawnMusicName[MAXPLAYERS + 1][EFFECT_NAME_LEN];
char g_sSpawnMusicQuality[MAXPLAYERS + 1][32];
char g_sUpgradeMusic[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fUpgradeMusicLength[MAXPLAYERS + 1];
char g_sUpgradeMusicName[MAXPLAYERS + 1][EFFECT_NAME_LEN];
char g_sUpgradeMusicQuality[MAXPLAYERS + 1][32];
/* Files of the items of stocksounds.sp, "" = none. */
char g_sEntranceTheme[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fEntranceThemeLength[MAXPLAYERS + 1];
char g_sSpraySound[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sRoundStartMusic[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fRoundStartMusicLength[MAXPLAYERS + 1];
char g_sRoundStartMusicName[MAXPLAYERS + 1][EFFECT_NAME_LEN];
char g_sRoundStartMusicQuality[MAXPLAYERS + 1][32];
char g_sRoundMusic[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fRoundMusicLength[MAXPLAYERS + 1];
char g_sRoundMusicName[MAXPLAYERS + 1][EFFECT_NAME_LEN];
char g_sRoundMusicQuality[MAXPLAYERS + 1][32];
/** Sprite of the emote over the head (emote.sp, afk_sprite.sp), "" = none. */
char g_sCurrentEmote[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
/** Row of backbling.sp, -1 = none. */
int g_iBackbling[MAXPLAYERS + 1] = { -1, ... };

stock bool Effects_IsHuman(int client)
{
	return Titan_IsValidClient(client, false);
}

/** Legacy g_bIsSF2ClientGhost: ghosts get no emote/trail. */
stock bool Effects_IsGhost(int client)
{
	return GetFeatureStatus(FeatureType_Native, "SF2_IsClientInGhostMode") == FeatureStatus_Available
		&& SF2_IsClientInGhostMode(client);
}

/** Legacy RemoveHEX + RemoveHEX of "Rarity Name" display strings. */
stock void Effects_ItemLabel(const char[] quality, const char[] name, char[] out, int maxlen)
{
	Format(out, maxlen, "%s %s", quality, name);
	Titan_RemoveHexColors(out, maxlen);
}

/** Legacy PrintItemMessage: only to players with item notifications on. */
stock void Effects_PrintItemMessage(int client, const char[] message)
{
	if (Effects_IsHuman(client) && g_Settings[client].itemNotifications)
	{
		Titan_PrintLine(client, C_DEFAULT, message);
	}
}
