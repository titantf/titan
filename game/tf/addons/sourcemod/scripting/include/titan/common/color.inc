// Shared render-color stocks (ported from titan/stock/color.sp). FROZEN for domains (§10.1.1).
#if defined _titan_common_color_included
 #endinput
#endif
#define _titan_common_color_included

#include <sdktools>
#include <titan/common/entity>

static stock void Titan_ColorOwned(int client, const char[] classname, int r, int g, int b, int a)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, classname)) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_hOwnerEntity") && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			SetEntityRenderMode(entity, RENDER_NORMAL);
			SetEntityRenderColor(entity, r, g, b, a);
		}
	}
}

stock void Titan_ColorWeapons(int client, int r, int g, int b, int a)
{
	for (int slot = 0; slot < 5; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (Titan_IsValidEnt(weapon))
		{
			SetEntityRenderMode(weapon, RENDER_NORMAL);
			SetEntityRenderColor(weapon, r, g, b, a);
		}
	}
}

stock void Titan_ColorWearables(int client, int r, int g, int b, int a)
{
	Titan_ColorOwned(client, "tf_wearable", r, g, b, a);
	Titan_ColorOwned(client, "tf_wearable_demoshield", r, g, b, a);
}

/** Color body, weapons and wearables; 255,255,255,255 resets everything. */
stock void Titan_ColorBody(int client, int r, int g, int b, int a)
{
	Titan_ColorWeapons(client, r, g, b, a);
	Titan_ColorWearables(client, r, g, b, a);
	SetEntityRenderMode(client, RENDER_NORMAL);
	SetEntityRenderColor(client, r, g, b, a);
}

stock void Titan_UncolorBody(int client)
{
	Titan_ColorBody(client, 255, 255, 255, 255);
}

/** "FF8800" → r,g,b (false when not 6 hex digits). */
stock bool Titan_ParseHexColor(const char[] hex, int &r, int &g, int &b)
{
	int start = hex[0] == '#' ? 1 : 0;
	if (strlen(hex[start]) != 6)
	{
		return false;
	}
	int value = 0;
	for (int i = start; i < start + 6; i++)
	{
		int c = CharToLower(hex[i]);
		int digit;
		if (c >= '0' && c <= '9')
		{
			digit = c - '0';
		}
		else if (c >= 'a' && c <= 'f')
		{
			digit = c - 'a' + 10;
		}
		else
		{
			return false;
		}
		value = (value << 4) | digit;
	}
	r = (value >> 16) & 0xFF;
	g = (value >> 8) & 0xFF;
	b = value & 0xFF;
	return true;
}
