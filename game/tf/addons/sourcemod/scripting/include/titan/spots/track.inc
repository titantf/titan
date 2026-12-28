// The way of the payload cart, and of any train. The spot finder (titan/spots)
// keeps clear of the cart where it stands, not of the track ahead of it. For
// what stands on the map for minutes: the merchants (titantf/titan#340) and the
// stray pets (#3610).
//
// Use:
//   TitanTrack_Read();                  // once, before a round of spots
//   if (TitanTrack_Near(spot)) ...      // another spot, please
#if defined _titan_spots_track_included
 #endinput
#endif
#define _titan_spots_track_included

#include <sdktools>

#define TITAN_TRACK_MAX 512
#define TITAN_TRACK_CLEAR 224.0 // units: the cart and the players who push it

// Per plugin (each plugin compiles its own copy).
stock float g_flTitanTrackFrom[TITAN_TRACK_MAX][3];
stock float g_flTitanTrackTo[TITAN_TRACK_MAX][3];
stock int g_iTitanTrackPieces;

/** How far `at` is from the straight line between `a` and `b`. */
stock float TitanTrack_LineDistance(const float at[3], const float a[3], const float b[3])
{
	float along[3], to[3], close[3];
	SubtractVectors(b, a, along);
	SubtractVectors(at, a, to);
	float length = GetVectorDotProduct(along, along);
	float share = length > 0.0 ? GetVectorDotProduct(to, along) / length : 0.0;
	if (share < 0.0)
	{
		share = 0.0;
	}
	if (share > 1.0)
	{
		share = 1.0;
	}
	for (int i = 0; i < 3; i++)
	{
		close[i] = a[i] + along[i] * share;
	}
	return GetVectorDistance(at, close);
}

/** Every path_track with the way to its next ones. */
stock void TitanTrack_Read()
{
	static const char fields[][] = { "m_pnext", "m_paltpath" };
	g_iTitanTrackPieces = 0;
	int node = -1;
	while (g_iTitanTrackPieces < TITAN_TRACK_MAX && (node = FindEntityByClassname(node, "path_track")) != -1)
	{
		float from[3];
		GetEntPropVector(node, Prop_Data, "m_vecAbsOrigin", from);
		for (int i = 0; i < sizeof(fields) && g_iTitanTrackPieces < TITAN_TRACK_MAX; i++)
		{
			int next = HasEntProp(node, Prop_Data, fields[i]) ? GetEntPropEnt(node, Prop_Data, fields[i]) : -1;
			if (next == -1 && i > 0)
			{
				continue;
			}
			g_flTitanTrackFrom[g_iTitanTrackPieces] = from;
			if (next == -1)
			{
				g_flTitanTrackTo[g_iTitanTrackPieces] = from; // the end of the track
			}
			else
			{
				GetEntPropVector(next, Prop_Data, "m_vecAbsOrigin", g_flTitanTrackTo[g_iTitanTrackPieces]);
			}
			g_iTitanTrackPieces++;
		}
	}
}

/** Would a cart come past here? */
stock bool TitanTrack_Near(const float at[3])
{
	for (int i = 0; i < g_iTitanTrackPieces; i++)
	{
		if (TitanTrack_LineDistance(at, g_flTitanTrackFrom[i], g_flTitanTrackTo[i]) < TITAN_TRACK_CLEAR)
		{
			return true;
		}
	}
	return false;
}
