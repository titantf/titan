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
char g_sTaunt[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sUbercharge[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sDeathCry[MAXPLAYERS + 1][EFFECT_FN_LEN];
char g_sTrail[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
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

/** SF2 ghost check (optional native of the Slender Fortress plugin). */
native bool SF2_IsClientInGhostMode(int client);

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
