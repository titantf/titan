// titan-cosmetics: which of our class models a first join downloads (titantf/titan#1690).
//
// A statue skin and a fitted skin have one model per class, four files each, and TF2 fetches the files of a join
// one by one, before the player sees the map. So a map offers only the models that somebody wore here in the last
// SKIN_OFFER_HOURS hours, and the Fox Tail for SKIN_OFFER_TAIL_HOURS after somebody had it on. The names are in the list
// of the custom taunts (used-lately.inc): "skin_<place>_<class>" and "skin_tail". What is offered changes at a map start only.
//
// Every model stays on the server and in the menu. A skin that nobody had on lately shows at once to players with
// Titan Launcher, whose pack has all of these files. For the others the class model stands in, as for a player who
// turned downloads off (skin_viewers.sp), until the next map offers it. The wearer is told, once a map.

#include <titan/common/used-lately>

#define SKIN_OFFER_HOURS 6
#define SKIN_OFFER_TAIL_HOURS 24
/** The places in the names: the statue skins (STATUE_*), then the fitted ones (SkinFitted_Kind). */
#define SKIN_OFFER_STATUES 3

/** Model -> it is in this map's downloads table; one that is not in here is not ours to offer. */
static StringMap s_Models;
/** The player knows that others do not see their skin yet (this map). */
static bool s_bTold[MAXPLAYERS + 1];

/** Before the models are offered (SkinStatue_OnMapStart, SkinFitted_OnMapStart, SkinTail_OnMapStart). */
void SkinOffered_OnMapStart()
{
	if (s_Models == null)
	{
		s_Models = new StringMap();
	}
	s_Models.Clear();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_bTold[client] = false;
	}
}

void SkinOffered_Reset(int client)
{
	s_bTold[client] = false;
}

/** The name of a menu value in the list, and how many hours a use counts; 0 for a skin without models of ours. */
static int SkinOffered_Name(const char[] skin, int cls, char[] name, int size)
{
	if (SkinTail_Is(skin))
	{
		strcopy(name, size, "skin_tail");
		return SKIN_OFFER_TAIL_HOURS;
	}
	int place = Skin_Statue(skin);
	if (place == -1)
	{
		int fitted = SkinFitted_Kind(skin);
		if (fitted == -1)
		{
			return 0;
		}
		place = SKIN_OFFER_STATUES + fitted;
	}
	FormatEx(name, size, "skin_%d_%d", place, cls);
	return SKIN_OFFER_HOURS;
}

/** A player here has this skin on, or just picked it: the next map offers its model. */
void SkinOffered_Note(const char[] skin, int cls)
{
	char name[16];
	if (SkinOffered_Name(skin, cls, name, sizeof(name)) > 0)
	{
		UsedLately_Mark(name);
	}
}

/** At map start: the model that `skin` has on this class. True when its files are in the downloads table: it was worn lately. */
bool SkinOffered_Model(const char[] model, const char[] skin, int cls)
{
	char name[16];
	int hours = SkinOffered_Name(skin, cls, name, sizeof(name));
	if (hours == 0 || UsedLately(name, hours))
	{
		Titan_AddModelDownloads(model);
		s_Models.SetValue(model, true);
		return true;
	}
	// Two skins may share one model: the other one may have offered it.
	s_Models.SetValue(model, false, false);
	return false;
}

/** A model of ours that this map does not offer: only Titan Launcher's players have it. */
bool SkinOffered_IsLeftOut(const char[] model)
{
	bool offered = true;
	return s_Models != null && s_Models.GetValue(model, offered) && !offered;
}

/** After all models: how many a first join gets. */
void SkinOffered_Log()
{
	int offered = 0;
	bool is = false;
	char model[PLATFORM_MAX_PATH];
	StringMapSnapshot models = s_Models.Snapshot();
	for (int i = 0; i < models.Length; i++)
	{
		models.GetKey(i, model, sizeof(model));
		offered += s_Models.GetValue(model, is) && is ? 1 : 0;
	}
	LogMessage("Skins: a first join downloads %d of %d models, those worn here lately.", offered, models.Length);
	delete models;
}

/** The menu value of the skin that goes on now (a "Random" pick is not one): it counts for the next maps. */
void SkinOffered_OnWear(int client, const char[] skin, int cls)
{
	if (!Cosmetics_IsHuman(client) || !SkinApply_Allowed(client))
	{
		return;
	}
	SkinOffered_Note(skin, cls);
	char model[PLATFORM_MAX_PATH];
	if (!s_bTold[client] && SkinOffered_ModelOf(skin, cls, model, sizeof(model)) && !SkinViewers_MayOwn(model))
	{
		s_bTold[client] = true;
		Cosmetics_Reply(client, "Players with Titan Launcher see your skin now, everyone else from the next map.");
	}
}

/** The player just picked this skin: tells them who does not see it yet. */
void SkinOffered_Tell(int client, const char[] skin, int cls)
{
	char model[PLATFORM_MAX_PATH];
	if (SkinOffered_ModelOf(skin, cls, model, sizeof(model)) && SkinOffered_IsLeftOut(model))
	{
		s_bTold[client] = true;
		Cosmetics_Reply(client, "Players with Titan Launcher see it now, everyone else from the next map.");
	}
}

/** The model a menu value has on this class; false when a statue has none here. */
static bool SkinOffered_ModelOf(const char[] skin, int cls, char[] model, int size)
{
	int statue = Skin_Statue(skin);
	if (statue != -1)
	{
		return SkinStatue_ModelOf(cls, statue, model, size);
	}
	if (SkinTail_Is(skin))
	{
		strcopy(model, size, SKIN_TAIL_MODEL);
		return true;
	}
	strcopy(model, size, skin);
	SkinFitted_Resolve(model, size, cls);
	return true;
}
