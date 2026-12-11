// titan-effects: taunt and ubercharge reactions (legacy
// titan/item/type/{taunt,ubercharge}.sp). The taunt hook runs for every
// emitted sound, so it only touches cached strings.

#define TAUNT_DIR_FORMAT "Titan2.1/Content/Items/8/%s.mp3"
#define UBER_DIR_FORMAT "Titan2.1/Content/Items/9/%s.mp3"
#define TAUNT_DEFAULT_GUITAR "player/brutal_legend_taunt.wav"

void Reactions_Init()
{
	AddNormalSoundHook(Hook_TauntReaction);
	HookEvent("player_chargedeployed", Event_UberchargeReaction);
}

/** Replaces the conga/disco and guitar taunt music with the equipped taunt reaction. */
public Action Hook_TauntReaction(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (entity < 1 || entity > MaxClients || g_sTaunt[entity][0] == '\0' || !IsClientInGame(entity))
	{
		return Plugin_Continue;
	}
	char sound[PLATFORM_MAX_PATH];
	if (StrContains(sample, "disco", false) != -1)
	{
		// Only the three disco reactions (legacy item ids 1425–1427) replace this one.
		int itemId = StringToInt(g_sTaunt[entity]);
		if (itemId >= 1425 && itemId <= 1427)
		{
			Format(sound, sizeof(sound), TAUNT_DIR_FORMAT, g_sTaunt[entity]);
			Sound_Precache(sound);
			EmitSoundToAll(sound, entity, SNDCHAN_BODY, _, _, 1.0, 100);
			return Plugin_Handled;
		}
		return Plugin_Continue;
	}
	if (StrContains(sample, "brutal_legend_taunt", false) != -1 && Voice_IsSafeName(g_sTaunt[entity]))
	{
		Format(sound, sizeof(sound), TAUNT_DIR_FORMAT, g_sTaunt[entity]);
		Sound_Body(sound, entity, TAUNT_DEFAULT_GUITAR);
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

public void Event_UberchargeReaction(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client) || !Voice_IsSafeName(g_sUbercharge[client]))
	{
		return;
	}
	if (!Titan_IsValidEnt(GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary)))
	{
		return;
	}
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), UBER_DIR_FORMAT, g_sUbercharge[client]);
	Sound_Body(sound, client);
	int patient = Titan_GetHealingTarget(client);
	if (patient > 0)
	{
		Sound_Body(sound, patient);
	}
}
