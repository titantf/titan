// titan-cosmetics: a gold or ice copy of something a player wears, holds or
// taunts with (titantf/titan#1487, #1549). Hats (skin_covers.sp) and the held
// weapon (skin_weapons.sp) use it; nothing here knows what the source is.
//
// Why a copy: the game draws the material the item definition names, which the
// client reads when an item first arrives, so an entity cannot turn gold in
// place. A copy is a wearable on the player's bones with the same model whose
// item is the stock Golden Wrench (169), so it draws in that wrench's metal.
// Better, when we have it: our own model of the same thing (skin_cast.sp), which
// brings the body's gold or ice itself; its item is a plain hat, as item 169
// would put its metal over our model too.
// Behind a switch (skin_stock.sp): an Australium item in its gold style, for the
// weapon models that have a gold skin of TF2's own. For the other weapons: an item
// in a plain war paint of TF2, tinted gold (skin_paint.sp).
//
// Use:
//   SkinCopy_Make      a copy of an entity, or (source -1) of a model alone. The
//                      caller says what ends it (SKIN_END_*) and how it goes with
//                      the source (SKIN_COPY_*). -1 when there is no room for an
//                      entity or no TF2Items: the source stays as it is.
//   SkinCopy_Retarget  the same copy shows another source: no new entity.
//   SkinCopy_Show      hides the copy for a while (nothing to cover now) and shows it
//                      again: no new entity either.
//   SkinCopy_RemoveFor something ended: every copy that ends with it goes, and a
//                      source it hid shows again.
// A copy whose source is gone, or that the game removed, is cleaned up by itself.

/** Golden Wrench: its item definition carries the gold metal and hides no body part. */
#define SKIN_COPY_GOLD_ITEM TITAN_SKIN_COPY_ITEM
/** Copies of one player: 8 hats (none in TF2's own gold), the held weapon in third and first person in the looks its weapons need (3 or so each), 2 worn weapons. */
#define SKIN_COPIES_MAX 16

/** EF_NODRAW: the entity is not drawn. */
#define SKIN_EF_NODRAW 0x20

/** The source turns invisible while it has the copy, and visible again after. */
#define SKIN_COPY_HIDE (1 << 0)
/** The source stays visible: the copy is drawn after it, over it. */
#define SKIN_COPY_OVER (1 << 1)
/** On the player's view model instead of the body: only the player sees it, in first person. */
#define SKIN_COPY_VIEW (1 << 2)
/** The model is one of ours (skin_cast.sp): it has the material itself. */
#define SKIN_COPY_CAST (1 << 3)
/** Made as an Australium item in its gold style (skin_stock.sp): the model's own gold skin shows. */
#define SKIN_COPY_STOCK (1 << 4)
/** Over a part of a disguise: only the enemies of the Spy see it (disguise_skin.sp). */
#define SKIN_COPY_DISGUISE (1 << 5)
/** Made as an item in a war paint, in the gold tint (skin_paint.sp). Not in first person: no tint there. */
#define SKIN_COPY_PAINT (1 << 6)

enum struct SkinCopy
{
	int entity;   // reference of the copy
	int source;   // reference of what it shows, INVALID_ENT_REFERENCE for a model alone
	int ends;     // SKIN_END_*
	int flags;    // SKIN_COPY_*
}

static SkinCopy s_Copies[MAXPLAYERS + 1][SKIN_COPIES_MAX];
/** Used slots, so an entity that goes away costs nothing on players without copies. */
static int s_iUsed[MAXPLAYERS + 1];
static bool s_bSweep;

/** Forgets the copies of a player who left; the game removes a leaving player's wearables. */
void SkinCopy_Reset(int client)
{
	s_iUsed[client] = 0;
	for (int i = 0; i < SKIN_COPIES_MAX; i++)
	{
		s_Copies[client][i].entity = INVALID_ENT_REFERENCE;
		s_Copies[client][i].source = INVALID_ENT_REFERENCE;
	}
}

/** The entities go with the map. */
void SkinCopy_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		SkinCopy_Reset(client);
	}
}

/** The player has a copy of anything. */
bool SkinCopy_Any(int client)
{
	return s_iUsed[client] > 0;
}

/** `entity` is a live copy on this player. */
bool SkinCopy_Owns(int client, int entity)
{
	if (entity <= MaxClients || s_iUsed[client] == 0)
	{
		return false;
	}
	for (int i = 0; i < SKIN_COPIES_MAX; i++)
	{
		if (EntRefToEntIndex(s_Copies[client][i].entity) == entity)
		{
			return true;
		}
	}
	return false;
}

/** The copy of `source` (an entity), or -1. */
int SkinCopy_Of(int client, int source)
{
	for (int i = 0; i < SKIN_COPIES_MAX && s_iUsed[client] > 0; i++)
	{
		if (EntRefToEntIndex(s_Copies[client][i].source) == source)
		{
			int copy = EntRefToEntIndex(s_Copies[client][i].entity);
			if (copy > MaxClients)
			{
				return copy;
			}
		}
	}
	return -1;
}

/** `copy` draws the model of index `model` that `source` shows in gold or ice: with our own model, else in gold metal. */
bool SkinCopy_Draws(int copy, int source, int model, int kind)
{
	int shown = GetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", _, 0);
	if (shown == 0)
	{
		shown = GetEntProp(copy, Prop_Send, "m_nModelIndex");
	}
	int item = GetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex");
	int cast = SkinCast_Of(source, model);
	if (cast != 0 && shown == cast)
	{
		return item != SKIN_COPY_GOLD_ITEM && GetEntProp(copy, Prop_Send, "m_iTeamNum") == SkinCopy_CastTeam(kind);
	}
	return kind == STATUE_GOLD && shown == model && item == SKIN_COPY_GOLD_ITEM;
}

/**
 * `copy` shows `source` with the model of index `model` as the Australium item `item` in its gold style.
 * Read back from the copy, with no link to a weapon: the game would take the skin from that weapon.
 */
bool SkinCopy_DrawsStock(int client, int copy, int source, int model, int item)
{
	int shown = GetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", _, 0);
	if (shown == 0)
	{
		shown = GetEntProp(copy, Prop_Send, "m_nModelIndex");
	}
	if (shown != model || GetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex") != item
		|| GetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith") != -1)
	{
		return false;
	}
	Address style = TF2Attrib_GetByDefIndex(copy, SKIN_ATTRIB_STYLE);
	if (style == Address_Null || TF2Attrib_GetValue(style) != SKIN_STOCK_STYLE)
	{
		return false;
	}
	for (int i = 0; i < SKIN_COPIES_MAX; i++)
	{
		if (EntRefToEntIndex(s_Copies[client][i].entity) == copy)
		{
			return EntRefToEntIndex(s_Copies[client][i].source) == source;
		}
	}
	return false;
}

/** The game draws a worn item's first skin on red and its second on blue: our models have gold and ice there. */
static int SkinCopy_CastTeam(int kind)
{
	return view_as<int>(kind == STATUE_ICE ? TFTeam_Blue : TFTeam_Red);
}

/** Tints an entity gold or ice blue; the paintable part only on a paintable hat. */
void SkinCopy_Tint(int entity, int kind)
{
	SetEntityRenderMode(entity, RENDER_NORMAL);
	SetEntityRenderColor(entity, g_iStatueTint[kind][0], g_iStatueTint[kind][1], g_iStatueTint[kind][2], 255);
}

/** A free slot. A dead copy of the same source gives its slot up: the source is about to get a new one. */
static int SkinCopy_Slot(int client, int source)
{
	int free = -1;
	for (int i = 0; i < SKIN_COPIES_MAX; i++)
	{
		if (s_Copies[client][i].entity != INVALID_ENT_REFERENCE && source != -1
			&& EntRefToEntIndex(s_Copies[client][i].entity) == -1 && EntRefToEntIndex(s_Copies[client][i].source) == source)
		{
			SkinCopy_Clear(client, i);
		}
		if (free == -1 && s_Copies[client][i].entity == INVALID_ENT_REFERENCE)
		{
			free = i;
		}
	}
	return free;
}

static void SkinCopy_Clear(int client, int slot)
{
	s_Copies[client][slot].entity = INVALID_ENT_REFERENCE;
	s_Copies[client][slot].source = INVALID_ENT_REFERENCE;
	s_iUsed[client]--;
}

/**
 * Puts a copy that shows the model of index `model` in the look of `kind` on the player.
 * `item` is the item it is made as: a hat's own, so the game picks that hat's model for the
 * class; 0 when `model` says it all. Ice needs SKIN_COPY_CAST: no stock item has it.
 * SKIN_COPY_STOCK needs SkinStock_On() and an item of SkinStock_Item. SKIN_COPY_PAINT needs
 * SkinPaint_On(), a source, and no item: the model says which.
 * Returns the copy, or -1.
 */
int SkinCopy_Make(int client, int source, int model, int kind, int ends, int flags, int item = 0)
{
	int slot = SkinCopy_Slot(client, source);
	if (slot == -1 || !Cosmetics_HasTF2Items())
	{
		return -1;
	}
	bool cast = (flags & SKIN_COPY_CAST) != 0;
	bool paint = (flags & SKIN_COPY_PAINT) != 0;
	int alpha = 255;
	if (paint)
	{
		item = SkinPaint_Item(source, model, alpha);
	}
	else if (item == 0)
	{
		item = cast ? SKIN_WEARABLE_ITEM : SKIN_COPY_GOLD_ITEM;
	}
	int copy = SkinApply_GiveItem(client, item, (flags & SKIN_COPY_VIEW) != 0 ? "tf_wearable_vm" : "tf_wearable");
	if (copy == -1)
	{
		return -1;
	}
	// Before any client has seen it. Without the item's own effects: a kill must not turn the victim gold.
	if (cast)
	{
		SetEntProp(copy, Prop_Send, "m_iTeamNum", SkinCopy_CastTeam(kind));
	}
	else if ((flags & SKIN_COPY_STOCK) != 0)
	{
		TF2Attrib_SetByDefIndex(copy, SKIN_ATTRIB_STYLE, SKIN_STOCK_STYLE);
	}
	else if (paint)
	{
		SkinPaint_Put(copy);
	}
	else
	{
		SetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex", SKIN_COPY_GOLD_ITEM);
	}
	SetEntProp(copy, Prop_Send, "m_bOnlyIterateItemViewAttributes", 1);
	SkinApply_HideName(copy);
	if ((flags & SKIN_COPY_DISGUISE) != 0)
	{
		SkinCopy_Disguise(copy);
		if (!cast)
		{
			SetEntProp(copy, Prop_Send, "m_iTeamNum", GetEntProp(client, Prop_Send, "m_nDisguiseTeam"));
		}
	}
	if (GetEntProp(copy, Prop_Send, "m_nModelIndex") != model)
	{
		if (model <= 0)
		{
			// A model the game loads on demand cannot be named here: the source keeps its tint.
			TF2_RemoveWearable(client, copy);
			return -1;
		}
		SetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", model, _, 0);
	}
	if (paint)
	{
		// The paint is a plain light colour: the tint makes it gold.
		SetEntityRenderColor(copy, g_iStatueTint[kind][0], g_iStatueTint[kind][1], g_iStatueTint[kind][2], alpha);
	}
	else
	{
		// White: a tint would only darken the metal, and the body's gold has none either (#1549).
		SetEntityRenderColor(copy, 255, 255, 255, 255);
	}
	if ((flags & SKIN_COPY_OVER) != 0)
	{
		// Same model on the same bones: in the pass of the see-through things it is drawn after the source.
		SetEntityRenderMode(copy, RENDER_TRANSCOLOR);
	}
	s_Copies[client][slot].entity = EntIndexToEntRef(copy);
	s_Copies[client][slot].source = INVALID_ENT_REFERENCE;
	s_Copies[client][slot].ends = ends;
	s_Copies[client][slot].flags = flags;
	s_iUsed[client]++;
	if (source != -1)
	{
		s_Copies[client][slot].source = EntIndexToEntRef(source);
		SetEntProp(copy, Prop_Send, "m_nBody", GetEntProp(source, Prop_Send, "m_nBody"));
		if ((flags & SKIN_COPY_HIDE) != 0)
		{
			SetEntityRenderMode(source, RENDER_TRANSCOLOR);
			SetEntityRenderColor(source, 255, 255, 255, 0);
		}
	}
	return copy;
}

/** `wearable` is a part of its owner's disguise now: the game draws it for the enemies of the Spy alone, and takes it off with the disguise. */
void SkinCopy_Disguise(int wearable)
{
	SetEntProp(wearable, Prop_Send, "m_bDisguiseWearable", 1);
}

/** `copy` shows `source` with the model of index `model` (above 0) from now on. Not for SKIN_COPY_HIDE. */
void SkinCopy_Retarget(int client, int copy, int source, int model)
{
	for (int i = 0; i < SKIN_COPIES_MAX; i++)
	{
		if (EntRefToEntIndex(s_Copies[client][i].entity) == copy)
		{
			s_Copies[client][i].source = EntIndexToEntRef(source);
			if (GetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", _, 0) != model)
			{
				SetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", model, _, 0);
			}
			int body = GetEntProp(source, Prop_Send, "m_nBody");
			if (GetEntProp(copy, Prop_Send, "m_nBody") != body)
			{
				SetEntProp(copy, Prop_Send, "m_nBody", body);
			}
			return;
		}
	}
}

/** The copy is drawn, or not for now. It stays on the player either way. */
void SkinCopy_Show(int copy, bool show)
{
	int effects = GetEntProp(copy, Prop_Send, "m_fEffects");
	int wanted = show ? effects & ~SKIN_EF_NODRAW : effects | SKIN_EF_NODRAW;
	if (wanted != effects)
	{
		SetEntProp(copy, Prop_Send, "m_fEffects", wanted);
	}
}

bool SkinCopy_IsShown(int copy)
{
	return (GetEntProp(copy, Prop_Send, "m_fEffects") & SKIN_EF_NODRAW) == 0;
}

/** Takes one copy off and shows the source it hid. */
static void SkinCopy_Drop(int client, int slot)
{
	int copy = EntRefToEntIndex(s_Copies[client][slot].entity);
	int source = EntRefToEntIndex(s_Copies[client][slot].source);
	bool hid = (s_Copies[client][slot].flags & SKIN_COPY_HIDE) != 0;
	SkinCopy_Clear(client, slot);
	if (hid && source > MaxClients && IsValidEntity(source))
	{
		SetEntityRenderMode(source, RENDER_NORMAL);
		SetEntityRenderColor(source, 255, 255, 255, 255);
	}
	if (copy <= MaxClients || !IsValidEntity(copy))
	{
		return;
	}
	if (IsClientInGame(client) && GetEntPropEnt(copy, Prop_Send, "m_hOwnerEntity") == client)
	{
		TF2_RemoveWearable(client, copy);
	}
	else
	{
		RemoveEntity(copy);
	}
}

/** Takes off the copy `copy` of this player; its source stays as it is. */
void SkinCopy_Remove(int client, int copy)
{
	for (int i = 0; i < SKIN_COPIES_MAX && s_iUsed[client] > 0; i++)
	{
		if (EntRefToEntIndex(s_Copies[client][i].entity) == copy)
		{
			SkinCopy_Drop(client, i);
			return;
		}
	}
}

/** Takes off every copy that ends with one of `reasons` (SKIN_END_*). */
void SkinCopy_RemoveFor(int client, int reasons)
{
	for (int i = 0; i < SKIN_COPIES_MAX && s_iUsed[client] > 0; i++)
	{
		if (s_Copies[client][i].entity != INVALID_ENT_REFERENCE && (s_Copies[client][i].ends & reasons) != 0)
		{
			SkinCopy_Drop(client, i);
		}
	}
}

/** A source or a copy goes away: cleaned up the frame after. */
void SkinCopy_OnDestroyed(int entity)
{
	if (s_bSweep || entity <= MaxClients || !IsValidEntity(entity))
	{
		return;
	}
	int ref = EntIndexToEntRef(entity);
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int i = 0; i < SKIN_COPIES_MAX && s_iUsed[client] > 0; i++)
		{
			if (s_Copies[client][i].source == ref || s_Copies[client][i].entity == ref)
			{
				s_bSweep = true;
				RequestFrame(Frame_SkinCopySweep);
				return;
			}
		}
	}
}

public void Frame_SkinCopySweep()
{
	s_bSweep = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int i = 0; i < SKIN_COPIES_MAX && s_iUsed[client] > 0; i++)
		{
			if (s_Copies[client][i].entity == INVALID_ENT_REFERENCE)
			{
				continue;
			}
			bool alone = s_Copies[client][i].source == INVALID_ENT_REFERENCE;
			if (EntRefToEntIndex(s_Copies[client][i].entity) == -1 || (!alone && EntRefToEntIndex(s_Copies[client][i].source) == -1))
			{
				SkinCopy_Drop(client, i);
			}
		}
	}
}
