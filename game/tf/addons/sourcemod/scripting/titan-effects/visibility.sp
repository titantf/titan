// titan-effects: custom-content entities (emote sprites, trails) are
// transmitted to every human player (legacy Hook_VisibleToInstalled of
// titan/content.sp, applied to item effects), whatever their Custom Item Sounds
// setting is; that setting still mutes the item sounds (sound.sp). They hide
// from a player whose Titan content is outdated, until it is updated (#1442).
//
// A map offers the files of the items used last only, so that a first join stays
// short (worn.sp, titantf/titan#1690). An item whose material this map did not
// offer shows to players with Titan Launcher only: its pack has every file.

#define VISIBLE_ASK 10.0   // seconds between two looks at a player's launcher

/** Per entity: this map does not offer its material. */
static bool s_bNotOffered[TITAN_ENTITY_SLOTS];
static bool s_bHasPack[MAXPLAYERS + 1];
static float s_fPackAsked[MAXPLAYERS + 1];
/** The user id that was told about the launcher. */
static int s_iVisibleTold[MAXPLAYERS + 1];

/** An item file that is not in this map's downloads table; never a file of the game itself. */
static bool Visible_NotOffered(const char[] material)
{
	return WornPure_IsItemFile(material) && !Worn_IsListed(material);
}

/** For each new emote sprite and trail: slots of removed entities are used again. */
void Visible_SetMaterial(int entity, const char[] material)
{
	Worn_Used(material);
	if (Titan_EntSlot(entity))
	{
		s_bNotOffered[entity] = Visible_NotOffered(material);
	}
}

/** Forgets what is known of a player's launcher. */
void Visible_Reset(int client)
{
	s_bHasPack[client] = false;
	s_fPackAsked[client] = -VISIBLE_ASK;
}

/** The Titan Core pack of Titan Launcher is there and up to date (titan-server/packwarn.sp finds out). */
static bool Visible_HasPack(int client)
{
	float now = GetGameTime();
	if (now < s_fPackAsked[client] || now - s_fPackAsked[client] >= VISIBLE_ASK) // the clock starts again with a map
	{
		int value;
		s_fPackAsked[client] = now;
		s_bHasPack[client] = g_bApi && TitanAPI_GetSetting(client, "contentCore", value) && value == 1;
	}
	return s_bHasPack[client];
}

/** This player's game has the material of the entity, as far as we know. */
bool Visible_HasMaterial(int entity, int client)
{
	return !Titan_EntSlot(entity) || !s_bNotOffered[entity] || Visible_HasPack(client);
}

/** Takes the players out of `viewers` who cannot have the material; returns how many are left. */
int Visible_Filter(const char[] material, int[] viewers, int count)
{
	Worn_Used(material);
	if (!Visible_NotOffered(material))
	{
		return count;
	}
	int left;
	for (int i = 0; i < count; i++)
	{
		if (Visible_HasPack(viewers[i]))
		{
			viewers[left++] = viewers[i];
		}
	}
	return left;
}

/** Tells the owner, once a visit, who does not see the emote or spray they just used. */
void Visible_Tell(int client, const char[] material)
{
	int userid = GetClientUserId(client);
	if (s_iVisibleTold[client] != userid && Visible_NotOffered(material))
	{
		s_iVisibleTold[client] = userid;
		PrintToChat(client, TITAN_PLAIN ... "This item is new on this map. Players without Titan Launcher can see it from the next map.");
	}
}

public Action Hook_VisibleToInstalled(int entity, int client)
{
	Titan_LetHookDecide(entity);
	return Effects_IsHuman(client) && !g_Settings[client].contentOff && Visible_HasMaterial(entity, client)
		? Plugin_Continue : Plugin_Handled;
}

/** Trails: also not for a player in Low Performance Mode, or far away (#3639). */
public Action Hook_TrailTransmit(int entity, int client)
{
	Titan_LetHookDecide(entity);
	return Effects_IsHuman(client) && !g_Settings[client].lowPerformance && Visible_HasMaterial(entity, client)
		&& !Titan_IsEffectTooFar(GetEntPropEnt(entity, Prop_Send, "moveparent"), client)
		? Plugin_Continue : Plugin_Handled;
}
