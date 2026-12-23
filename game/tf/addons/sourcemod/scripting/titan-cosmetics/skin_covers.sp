// titan-cosmetics: hats and other worn cosmetics under a statue skin
// (titantf/titan#1487, skin_statue.sp).
//
// Golden: each hat gets a copy in gold metal (skin_copy.sp) and turns invisible.
// That is one entity per hat, 8 at most per player; without room for one (or
// without TF2Items) the hat keeps the tint.
//
// Ice: no stock item carries the ice material, so hats get an ice blue tint
// and no entity. On a paintable hat the game tints the paintable part only.
//
// On death all of it comes off first: the statue ragdoll puts the real gold or
// ice material on the hats too. The same when the skin comes off, or a
// disguise or cloak starts (SkinApply_Remove).

static bool SkinCovers_OwnedBy(int entity, int client)
{
	return entity > MaxClients && IsValidEntity(entity) && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client;
}

/** A wearable that is a weapon (Gunboats, Darwin's Danger Shield, Ali Baba's Wee Booties, Mantreads, Bootlegger, Cozy Camper). */
bool SkinCovers_IsWeapon(int item)
{
	return item == 133 || item == 231 || item == 405 || item == 444 || item == 608 || item == 642;
}

/** `entity` (a tf_wearable) is a hat or other cosmetic that shows on `client`: not ours, a weapon, part of one or a disguise. */
bool SkinCovers_IsHat(int client, int entity)
{
	return SkinCovers_OwnedBy(entity, client) && EntIndexToEntRef(entity) != g_iSkinWearable[client] && !SkinCopy_Owns(client, entity)
		&& GetEntProp(entity, Prop_Send, "m_bDisguiseWearable") == 0
		&& GetEntPropEnt(entity, Prop_Send, "m_hWeaponAssociatedWith") == -1
		&& !SkinCovers_IsWeapon(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"))
		&& GetEntProp(entity, Prop_Send, "m_nModelIndex") != 0
		&& (GetEntProp(entity, Prop_Send, "m_fEffects") & SKIN_EF_NODRAW) == 0;
}

/** The index of the model the hat shows: its style's, else its own. */
static int SkinCovers_Model(int hat)
{
	int style = GetEntProp(hat, Prop_Send, "m_nModelIndexOverrides", _, 0);
	return style != 0 ? style : GetEntProp(hat, Prop_Send, "m_nModelIndex");
}

/** Every hat of the player looks like the statue `kind`. */
void SkinCovers_Put(int client, int kind)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (SkinCovers_IsHat(client, entity))
		{
			SkinCovers_Dress(client, entity, kind);
		}
	}
}

static void SkinCovers_Dress(int client, int hat, int kind)
{
	if (SkinCopy_Of(client, hat) != -1)
	{
		return;
	}
	SkinCopy_Tint(hat, kind);
	if (kind == STATUE_GOLD)
	{
		// Made as the hat itself, so the game gives it the hat's model for this class.
		SkinCopy_Make(client, hat, SkinCovers_Model(hat), kind, SKIN_END_ALWAYS, SKIN_COPY_HIDE, GetEntProp(hat, Prop_Send, "m_iItemDefinitionIndex"));
	}
}

/** All copies that end with `reason` (SKIN_END_*) off, the weapon's too, and every hat visible in its own colours. */
void SkinCovers_Remove(int client, int reason)
{
	SkinCopy_RemoveFor(client, reason);
	Titan_ColorWearables(client, 255, 255, 255, 255);
}

/** How many hats the living player wears, and how many of them show as the statue `kind`. */
int SkinCovers_Count(int client, int kind, int &hats)
{
	hats = 0;
	int done = 0, entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (!SkinCovers_IsHat(client, entity))
		{
			continue;
		}
		hats++;
		int color[4];
		GetEntityRenderColor(entity, color[0], color[1], color[2], color[3]);
		int cover = SkinCopy_Of(client, entity);
		if (cover != -1)
		{
			done += color[3] == 0 && SkinCopy_IsGold(cover, SkinCovers_Model(entity)) ? 1 : 0;
		}
		else if (kind == STATUE_ICE)
		{
			done += color[0] == g_iStatueTint[kind][0] && color[1] == g_iStatueTint[kind][1] && color[2] == g_iStatueTint[kind][2] ? 1 : 0;
		}
	}
	return done;
}

/** No copy is left and every hat shows in full: nothing of a statue skin is on them. */
bool SkinCovers_Clean(int client)
{
	if (SkinCopy_Any(client))
	{
		return false;
	}
	int entity = -1, color[4];
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (!SkinCovers_IsHat(client, entity))
		{
			continue;
		}
		GetEntityRenderColor(entity, color[0], color[1], color[2], color[3]);
		if (color[0] != g_Cos[client].bodyR || color[1] != g_Cos[client].bodyG || color[2] != g_Cos[client].bodyB || color[3] != 255)
		{
			return false;
		}
	}
	return true;
}

/** A cosmetic put on after the spawn: it has its owner, item and model one frame later. */
void SkinCovers_OnCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_wearable"))
	{
		RequestFrame(Frame_SkinCoversWorn, EntIndexToEntRef(entity));
	}
}

public void Frame_SkinCoversWorn(int ref)
{
	int hat = EntRefToEntIndex(ref);
	if (hat <= MaxClients || !IsValidEntity(hat))
	{
		return;
	}
	int client = GetEntPropEnt(hat, Prop_Send, "m_hOwnerEntity");
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client)
		|| !SkinApply_LeavesStatue(client) || !SkinApply_Showing(client) || !SkinCovers_IsHat(client, hat))
	{
		return;
	}
	SkinCovers_Dress(client, hat, SkinStatue_Kind(client));
	SkinStatue_CopyBody(client);
}
