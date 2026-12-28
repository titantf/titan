// titan-plus: how many Unusual effects fit on one player (#4622), and the particle of the special point.
// TF2 draws the effects of the player's own items, and no plugin can take one of them away from a viewer. So
// those count first, and the lost trails get the room that is left of titan_effects_player_max
// (Lost_PlayerRoom in lost_pure.sp).

#define LOST_UNUSUAL 5 // the item quality of Unusual

/** The special point holds an effect number: its particle has the same name in lost_data.sp. */
void Lost_SpecialParticle(const char[] value, int team, char[] particle, int maxlen)
{
	particle[0] = '\0';
	char name[LOST_VALUE_MAX];
	for (int i = 0; i < sizeof(g_sLostSpecial); i++)
	{
		if (StrEqual(value, g_sLostSpecial[i]))
		{
			strcopy(name, sizeof(name), g_sLostSpecialNames[i]);
			break;
		}
	}
	if (name[0] == '\0')
	{
		return;
	}
	ReplaceString(name, sizeof(name), "(Team Colored)", team == view_as<int>(TFTeam_Blue) ? "(BLU)" : "(RED)");
	for (int i = 0; i < sizeof(g_sLostNames); i++)
	{
		if (StrEqual(name, g_sLostNames[i]))
		{
			strcopy(particle, maxlen, g_sLostParticles[i]);
			return;
		}
	}
}

/** Effects that TF2 draws for the player's own items: each Unusual hat, and one for the weapon in hand. */
int Lost_UnusualItems(int client)
{
	int count = 0, entity = -1;
	char classname[32];
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") != client || !Lost_IsUnusual(entity))
		{
			continue;
		}
		GetEntityClassname(entity, classname, sizeof(classname));
		count += StrEqual(classname, "tf_wearable_vm") ? 0 : 1; // that one is on the view model
	}
	for (int slot = 0; slot <= TFWeaponSlot_Item2; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon > MaxClients && Lost_IsUnusual(weapon))
		{
			return count + 1;
		}
	}
	return count;
}

static bool Lost_IsUnusual(int item)
{
	return HasEntProp(item, Prop_Send, "m_iEntityQuality") && GetEntProp(item, Prop_Send, "m_iEntityQuality") == LOST_UNUSUAL;
}

public Action Timer_LostTrim(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Plus_IsHuman(client))
	{
		Lost_Trim(client);
	}
	return Plugin_Stop;
}

/**
 * Unusual items can come after the trails: the last points that no longer fit end now, and the player is told.
 * Returns how many points still show.
 */
int Lost_Trim(int client)
{
	int shown = 0;
	for (int i = 0; i < LOST_POINTS; i++)
	{
		shown += EntRefToEntIndex(g_iLostEntity[client][i]) > MaxClients ? 1 : 0;
	}
	if (shown == 0)
	{
		return 0;
	}
	int items = Lost_UnusualItems(client);
	int room = Lost_PlayerRoom(g_cvLostPlayerMax.IntValue, items);
	for (int i = LOST_POINTS - 1; i >= 0 && shown > room; i--)
	{
		if (EntRefToEntIndex(g_iLostEntity[client][i]) > MaxClients)
		{
			Lost_End(client, i);
			g_bLostOver[client][i] = true;
			Lost_TellRoom(client, items, room);
			shown--;
		}
	}
	return shown;
}

/** Once per connection: the player's own Unusual items take the room of some points (#4622). */
void Lost_TellRoom(int client, int items, int room)
{
	if (!g_bLostRoomTold[client])
	{
		g_bLostRoomTold[client] = true;
		g_iLostFull++;
		Plus_Reply(client, "One player can show %d Unusual effects at once. Your items have %d, so %d of your lost trails can show.",
			g_cvLostPlayerMax.IntValue, items, room);
	}
}
