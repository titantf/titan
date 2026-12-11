// `battlepass` snapshot section cache (legacy g_iBattlePass_Level / _XP,
// Client_GetBattlePass).

#define BATTLEPASS_SOUND_LEVELUP "misc/achievement_earned.wav"

bool g_bLoaded[MAXPLAYERS + 1];
bool g_bHasCampaign[MAXPLAYERS + 1];
char g_sCampaign[MAXPLAYERS + 1][64];
int g_iEndsAt[MAXPLAYERS + 1];
int g_iLevel[MAXPLAYERS + 1];
int g_iXp[MAXPLAYERS + 1];
int g_iXpPerLevel[MAXPLAYERS + 1];
int g_iMaxLevel[MAXPLAYERS + 1];

ConVar g_cvWebUrl;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_battlepass_web_url", "https://titan.tf/battlepass", "Website battle pass page opened from the !battlepass menu.");
	AutoExecConfig(true, "titan-battlepass");
}

void Cache_Reset(int client)
{
	g_bLoaded[client] = false;
	g_bHasCampaign[client] = false;
	g_sCampaign[client][0] = '\0';
	g_iEndsAt[client] = 0;
	g_iLevel[client] = 0;
	g_iXp[client] = 0;
	g_iXpPerLevel[client] = 100;
	g_iMaxLevel[client] = 0;
}

void Cache_Load(int client)
{
	if (!QL_IsHuman(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return;
	}
	int value;
	g_bHasCampaign[client] = TitanAPI_GetString(client, "battlepass.campaign.name", g_sCampaign[client], sizeof(g_sCampaign[]))
		&& g_sCampaign[client][0] != '\0';
	TitanAPI_SanitizeRemoteText(g_sCampaign[client], sizeof(g_sCampaign[]));
	g_iEndsAt[client] = TitanAPI_GetInt(client, "battlepass.campaign.endsAt", value) ? value : 0;
	g_iLevel[client] = TitanAPI_GetInt(client, "battlepass.level", value) ? value : 0;
	g_iXp[client] = TitanAPI_GetInt(client, "battlepass.xp", value) ? value : 0;
	g_iXpPerLevel[client] = TitanAPI_GetInt(client, "battlepass.xpPerLevel", value) && value > 0 ? value : 100;
	g_iMaxLevel[client] = TitanAPI_GetInt(client, "battlepass.maxLevel", value) ? value : 0;
	g_bLoaded[client] = true;
}

/** Legacy GetRarityColor (titan/item/function/rarity.sp). */
void Battlepass_QualityColor(const char[] quality, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "AC00E6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "C887EC", "921B54", "7A1515", "332075", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(quality, names[i], false))
		{
			Format(out, maxlen, "\x07%s", colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, QL_COLOR_WHITE);
}
