// titan-effects: custom-content entities (emote sprites, trails) are only
// transmitted to players who have the content pack (legacy
// Hook_VisibleToInstalled of titan/content.sp, applied to item effects).

public Action Hook_VisibleToInstalled(int entity, int client)
{
	if (Effects_IsHuman(client) && !g_Settings[client].mute)
	{
		return Plugin_Continue;
	}
	return Plugin_Handled;
}
