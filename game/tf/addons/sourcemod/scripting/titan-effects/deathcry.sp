// titan-effects: death cries (legacy titan/item/type/deathcry.sp).

#define DEATHCRY_DIR_FORMAT "Titan2.1/Content/Items/15/%s.mp3"

void DeathCry_Init()
{
	HookEvent("player_death", Event_DeathCry);
}

public void Event_DeathCry(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Effects_IsHuman(client) || g_sDeathCry[client][0] == '\0')
	{
		return;
	}
	char sound[PLATFORM_MAX_PATH];
	if (Voice_Resolve("death", g_sDeathCry[client], TF2_GetPlayerClass(client), DEATHCRY_DIR_FORMAT, sound, sizeof(sound)))
	{
		Sound_Voice(sound, client);
	}
}
