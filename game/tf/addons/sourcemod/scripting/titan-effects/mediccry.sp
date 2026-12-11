// titan-effects: medic calls (legacy titan/item/type/mediccry.sp, the
// "voicemenu" listener of core.sp). "voicemenu 0 0" (MEDIC!) also plays the
// equipped medic cry; "voicemenu 2 1" opens the battle cry menu.

#define MEDICCRY_DIR_FORMAT "Titan2.1/Content/Items/7/%s.mp3"

void MedicCry_Init()
{
	AddCommandListener(Listener_VoiceMenu, "voicemenu");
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
		BattleCall_Menu(client);
	}
	if (!IsPlayerAlive(client) || !StrEqual(arg, "0 0") || g_sMedicCry[client][0] == '\0')
	{
		return Plugin_Continue;
	}
	if (!Sound_CheckContent(client, "medic calls"))
	{
		return Plugin_Continue;
	}
	char sound[PLATFORM_MAX_PATH];
	if (Voice_Resolve("medic", g_sMedicCry[client], TF2_GetPlayerClass(client), MEDICCRY_DIR_FORMAT, sound, sizeof(sound)))
	{
		Sound_Voice(sound, client);
	}
	return Plugin_Continue;
}
