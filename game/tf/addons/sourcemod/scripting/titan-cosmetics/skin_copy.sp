// titan-cosmetics: a gold or ice copy of something a player wears, holds or
// taunts with (titantf/titan#1487, #1549). Hats (skin_covers.sp) and the held
// weapon (skin_weapons.sp) use it; nothing here knows what the source is.
//
// Why a copy: the game draws the material the item definition names, which the
// client reads when an item first arrives, so an entity cannot turn gold in
// place. A copy is a wearable on the player's bones with the same model whose
// item is the stock Golden Wrench (169), so it draws in that wrench's metal.
// No stock item carries the ice material: ice is a tint (g_iStatueTint).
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
#define SKIN_COPY_GOLD_ITEM 169
/** Copies of one player: 8 hats, the held weapon in third and first person, 2 to spare. */
#define SKIN_COPIES_MAX 12

/** What ends a copy. */
#define SKIN_END_SKIN (1 << 0)      // the skin came off or changed
#define SKIN_END_HIDE (1 << 1)      // disguise, cloak or another way to be hidden (titan/hidden.inc)
#define SKIN_END_DEATH (1 << 2)     // death, a Dead Ringer's fake one too
#define SKIN_END_LOADOUT (1 << 3)   // spawn, class change, resupply
#define SKIN_END_TAUNT (1 << 4)     // the taunt ended: for what only a taunt shows
#define SKIN_END_SWITCH (1 << 5)    // the player turned this kind of cover off (skin_weapons.sp)
/** Every copy ends with these. The map end clears all of them (SkinCopy_OnMapEnd). */
#define SKIN_END_ALWAYS (SKIN_END_SKIN | SKIN_END_HIDE | SKIN_END_DEATH | SKIN_END_LOADOUT)

/** EF_NODRAW: the entity is not drawn. */
#define SKIN_EF_NODRAW 0x20

/** The source turns invisible while it has the copy, and visible again after. */
#define SKIN_COPY_HIDE (1 << 0)
/** The source stays visible: the copy is drawn after it, over it. */
#define SKIN_COPY_OVER (1 << 1)
/** On the player's view model instead of the body: only the player sees it, in first person. */
#define SKIN_COPY_VIEW (1 << 2)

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

/** `copy` draws `model` in gold metal. */
bool SkinCopy_IsGold(int copy, int model)
{
	int shown = GetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", _, 0);
	return (shown != 0 ? shown : GetEntProp(copy, Prop_Send, "m_nModelIndex")) == model
		&& GetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex") == SKIN_COPY_GOLD_ITEM;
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
 * class; 0 when `model` says it all. Returns the copy, or -1.
 */
int SkinCopy_Make(int client, int source, int model, int kind, int ends, int flags, int item = 0)
{
	int slot = SkinCopy_Slot(client, source);
	if (slot == -1 || !Cosmetics_HasTF2Items())
	{
		return -1;
	}
	if (item == 0)
	{
		item = kind == STATUE_GOLD ? SKIN_COPY_GOLD_ITEM : SKIN_WEARABLE_ITEM;
	}
	int copy = SkinApply_GiveItem(client, item, (flags & SKIN_COPY_VIEW) != 0 ? "tf_wearable_vm" : "tf_wearable");
	if (copy == -1)
	{
		return -1;
	}
	// Before any client has seen it. Without the item's own effects: a kill must not turn the victim gold.
	if (kind == STATUE_GOLD)
	{
		SetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex", SKIN_COPY_GOLD_ITEM);
	}
	SetEntProp(copy, Prop_Send, "m_bOnlyIterateItemViewAttributes", 1);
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
	SkinCopy_Tint(copy, kind);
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
