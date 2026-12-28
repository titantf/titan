// titan-effects: medic calls (legacy titan/item/type/mediccry.sp, the
// "voicemenu" listener of core.sp). "voicemenu 0 0" (MEDIC!) also plays the
// equipped medic cry; "voicemenu 2 1" opens the battle cry menu.
//
// Voice commands can be spammed on titan servers (#958, titan-server/cvars.sp),
// so the medic cry has its own cooldown: one cry per player every
// MEDICCRY_COOLDOWN seconds. A spammed MEDIC! in between still goes through
// with the stock line. While the cry plays, the stock "MEDIC!" line of that
// call is held back from everyone who hears the cry (#321); players without
// the content pack still hear the stock line.

#define MEDICCRY_DIR_FORMAT "Titan2.1/Content/Items/7/%s.mp3"
#define MEDICCRY_COOLDOWN 2.0
/** The stock line of the same call comes in the same tick; this is slack. */
#define MEDICCRY_STOCK_WINDOW 0.5

static int g_iMedicCryUser[MAXPLAYERS + 1];
static float g_flMedicCryLast[MAXPLAYERS + 1];
static float g_flMedicCryPlayed[MAXPLAYERS + 1];

void MedicCry_Init()
{
	AddCommandListener(Listener_VoiceMenu, "voicemenu");
	AddNormalSoundHook(Hook_MedicCryStock);
}

/** True while `client`'s own medic cry from the last call is playing. */
static bool MedicCry_Playing(int client)
{
	return g_iMedicCryUser[client] == GetClientUserId(client)
		&& GetEngineTime() - g_flMedicCryPlayed[client] < MEDICCRY_STOCK_WINDOW;
}

public Action Listener_VoiceMenu(int client, const char[] command, int args)
{
	if (!Effects_IsHuman(client))
	{
		return Plugin_Continue;
	}
	char arg[8];
	GetCmdArgString(arg, sizeof(arg));
	if (StrEqual(arg, "2 1"))
	{
		BattleCall_Menu(client, 5);
	}
	if (!IsPlayerAlive(client) || !StrEqual(arg, "0 0") || g_sMedicCry[client][0] == '\0')
	{
		return Plugin_Continue;
	}
	// TF2 plays the line of the disguise to enemies: a cry over it gives the Spy away (#3876).
	if (TF2_IsPlayerInCondition(client, TFCond_Disguised))
	{
		return Plugin_Continue;
	}
	int userid = GetClientUserId(client);
	float now = GetEngineTime();
	if (g_iMedicCryUser[client] == userid && now - g_flMedicCryLast[client] < MEDICCRY_COOLDOWN)
	{
		return Plugin_Continue;
	}
	g_iMedicCryUser[client] = userid;
	g_flMedicCryLast[client] = now;
	if (!Sound_CheckContent(client, "medic calls"))
	{
		return Plugin_Continue;
	}
	char sound[PLATFORM_MAX_PATH];
	if (Voice_Resolve("medic", g_sMedicCry[client], TF2_GetPlayerClass(client), MEDICCRY_DIR_FORMAT, sound, sizeof(sound)))
	{
		Sound_Voice(sound, client);
		g_flMedicCryPlayed[client] = now;
	}
	return Plugin_Continue;
}

/**
 * Holds back the stock "MEDIC!" line ("..._medic01.mp3", robot voices too)
 * of a call that just played the medic cry, for the listeners who hear the
 * cry. Runs for every emitted sound, so the cheap checks come first.
 */
public Action Hook_MedicCryStock(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (entity < 1 || entity > MaxClients || g_sMedicCry[entity][0] == '\0' || !IsClientInGame(entity)
		|| !MedicCry_Playing(entity) || StrContains(sample, "_medic0", false) == -1)
	{
		return Plugin_Continue;
	}
	int kept = 0;
	for (int i = 0; i < numClients; i++)
	{
		int listener = clients[i];
		if (Effects_IsHuman(listener) && !g_Settings[listener].mute)
		{
			continue; // hears the medic cry instead
		}
		clients[kept++] = listener;
	}
	if (kept == numClients)
	{
		return Plugin_Continue;
	}
	numClients = kept;
	return kept == 0 ? Plugin_Stop : Plugin_Changed;
}
