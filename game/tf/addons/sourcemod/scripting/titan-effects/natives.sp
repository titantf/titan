// titan-effects: natives of include/titan/effects.inc.

void Natives_Register()
{
	CreateNative("TitanEffects_Emote", Native_Emote);
	CreateNative("TitanEffects_DrawWeapon", Native_DrawWeapon);
	CreateNative("TitanEffects_ShowSprayMenu", Native_ShowSprayMenu);
}

static int Native_Client(int param)
{
	int client = GetNativeCell(param);
	if (!Effects_IsHuman(client))
	{
		ThrowNativeError(SP_ERROR_PARAM, "Invalid client %d", client);
	}
	return client;
}

public any Native_Emote(Handle plugin, int numParams)
{
	int client = Native_Client(1);
	char itemFunction[EFFECT_FN_LEN];
	GetNativeString(2, itemFunction, sizeof(itemFunction));
	return Emote_Use(client, itemFunction);
}

public any Native_DrawWeapon(Handle plugin, int numParams)
{
	int client = Native_Client(1);
	char itemFunction[EFFECT_FN_LEN];
	GetNativeString(2, itemFunction, sizeof(itemFunction));
	return Weapon_Draw(client, itemFunction);
}

public any Native_ShowSprayMenu(Handle plugin, int numParams)
{
	Spray_Menu(Native_Client(1));
	return 0;
}
