// titantf/titan#3474: the bomb takes the route its arrows show on mvm_decoyinvasion and mvm_open_v2.
// Run by map-cfg/<map>.cfg on every load of the map.
//
// These maps close the routes that are not drawn with func_nav_avoid zones. The game gives such a zone
// only to the walk areas whose centre lies inside it (CFuncNavCost::UpdateAllNavCostDecoration), and
// here the walk areas are bigger than the zones: the zones below held one centre or none, so the bomb
// ignored the arrows. The script makes them as wide as the ways they are meant to close.
//
// Attack on Teufort spawns the map's entities again at every restart of a wave or mission, so the
// zones are set at each round start, and once more when a wave begins.
//
// The live servers take the network slot from entities that players never see
// (sig_etc_entity_limit_manager_convert_server_entity). Such a zone has the number 0, and a write to one
// of its networked properties crashes the server, so it stays as it is (titantf/titan#4634).

if (!("TitanBombRoutes" in getroottable()))
{
	::TitanBombRoutes <-
	{
		// Map, zone, its new corners in the world.
		maps =
		{
			mvm_decoyinvasion =
			{
				// The right way, the middle way next to it and the tunnel on the far right.
				bombpath_right_nav_avoid = [Vector(-230, -450, 100), Vector(1340, 200, 600)]
			}
			mvm_open_v2 =
			{
				bombpath_left_nav_avoid = [Vector(-1024, 448, -200), Vector(-400, 832, -100)]
				bombpath_right_nav_avoid = [Vector(-1024, -832, -200), Vector(-400, -448, -100)]
			}
		}

		// Returns how many zones were changed now.
		function Widen()
		{
			local map = GetMapName()
			if (!(map in maps))
				return 0
			local changed = 0
			foreach (name, box in maps[map])
			{
				local zone = null
				while (zone = Entities.FindByName(zone, name))
				{
					if (zone.GetClassname() != "func_nav_avoid" || zone.entindex() == 0
						|| NetProps.GetPropInt(zone, "m_Collision.m_nSolidType") == 2)
						continue
					// The game tests the walk areas against the zone's brush as long as it has one,
					// whatever its solid type and size say. Without a model the size below counts.
					NetProps.SetPropInt(zone, "m_nModelIndex", 0)
					zone.SetSolid(2) // SOLID_BBOX
					zone.SetSize(box[0] - zone.GetOrigin(), box[1] - zone.GetOrigin())
					// Twice, so that the zone stays on or off as it was: the game reads the zones again.
					EntFireByHandle(zone, "Toggle", "", 0, null, null)
					EntFireByHandle(zone, "Toggle", "", 0, null, null)
					changed++
				}
			}
			return changed
		}

		function OnGameEvent_teamplay_round_start(params) { ::TitanBombRoutes.Widen() }
		function OnGameEvent_mvm_begin_wave(params) { ::TitanBombRoutes.Widen() }
	}
	__CollectGameEventCallbacks(::TitanBombRoutes)
}

printl("titan_bomb_routes: on, " + ::TitanBombRoutes.Widen() + " zone(s) set at load")
