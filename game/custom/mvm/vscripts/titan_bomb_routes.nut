// titantf/titan#3474: the bomb takes the route its arrows show on mvm_decoyinvasion and mvm_open_v2.
// Run by map-cfg/<map>.cfg on every load of the map.
//
// These maps close the routes that are not drawn with func_nav_avoid zones. The game gives such a zone
// only to the walk areas whose centre lies inside it (CFuncNavCost::UpdateAllNavCostDecoration), and
// here the walk areas are bigger than the zones: the zones below held one centre or none, so the bomb
// ignored the arrows. The script puts a second zone with the same name next to each, as wide as the way
// it is meant to close. The map's relays switch both by that name.
//
// The game tests the walk areas against a zone's brush as long as it has one, whatever its size says.
// The map's own zones have a brush, so they stay as they are and the new ones have none.
//
// Attack on Teufort spawns the map's entities again at every restart of a wave or mission, which removes
// the new zones, so they are made at each round start, and when a wave begins without them.
//
// Never write a networked property of a zone here (NetProps.SetProp...). Rafmod takes the network slot
// from these zones on the live servers (sig_etc_entity_limit_manager_convert_server_entity), and such a
// write crashes the server (titantf/titan#4634).

if (!("TitanBombRoutes" in getroottable()))
{
	::TitanBombRoutes <-
	{
		// Map, name of the zone, corners of the wide one in the world.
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

		// Name, the wide zone that is there now.
		wide = {}

		// Returns how many wide zones were made now.
		function Widen()
		{
			local map = GetMapName()
			if (!(map in maps))
				return 0
			local made = 0
			foreach (name, box in maps[map])
			{
				if (name in wide && wide[name].IsValid())
					continue
				local zone = Entities.FindByName(null, name)
				if (!zone)
					continue
				local twin = SpawnEntityFromTable("func_nav_avoid", {
					targetname = name
					origin = box[0]
					team = 3 // the robots
					tags = "bomb_carrier"
					start_disabled = NetProps.GetPropBool(zone, "m_isDisabled") ? 1 : 0
				})
				twin.SetSolid(2) // SOLID_BBOX
				twin.SetSize(Vector(0, 0, 0), box[1] - box[0])
				wide[name] <- twin
				made++
			}
			return made
		}

		function OnGameEvent_teamplay_round_start(params) { ::TitanBombRoutes.Widen() }
		function OnGameEvent_mvm_begin_wave(params) { ::TitanBombRoutes.Widen() }
	}
	__CollectGameEventCallbacks(::TitanBombRoutes)
}

printl("titan_bomb_routes: on, " + ::TitanBombRoutes.Widen() + " wide zone(s) made at load")
