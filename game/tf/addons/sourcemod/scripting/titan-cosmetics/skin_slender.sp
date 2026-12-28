// titan-cosmetics: no skin on a proxy, the helper of a boss in Slender Fortress (#3264). The mode gives a proxy the
// model of the boss's helpers a moment after the respawn. A skin hides the player's own body and draws itself in its
// place, so nobody would see that model.

#include <titan/slender>

bool SkinSlender_IsProxy(int client)
{
	return GetFeatureStatus(FeatureType_Native, "SF2_IsClientProxy") == FeatureStatus_Available && SF2_IsClientProxy(client);
}

/** Forward of the mode, right after the respawn as a proxy, which put the skin on. */
public void SF2_OnClientSpawnedAsProxy(int client)
{
	if (Cosmetics_IsHuman(client))
	{
		SkinApply_Refresh(client, false);
	}
}

/** The mode ends the role in its own spawn event, which can come after the loadout: look again once both are through. */
void SkinSlender_OnInventory(int client)
{
	if (SkinSlender_IsProxy(client))
	{
		RequestFrame(SkinSlender_AfterSpawn, GetClientUserId(client));
	}
}

static void SkinSlender_AfterSpawn(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && !SkinSlender_IsProxy(client) && g_eSkinMode[client] == SkinMode_None)
	{
		SkinApply_Refresh(client, false);
	}
}
