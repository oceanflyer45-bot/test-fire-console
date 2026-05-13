# FiveM Fire Dispatch CAD

A fully automated dispatching website for a FiveM Fire/EMS server. Calls are generated automatically (or triggered by your FiveM resource), units are auto-assigned by priority and call type, and everything updates live across all connected dispatch screens.

> **Designed for automated dispatch only** — there is no manual call-taker workflow. Drop it on a VPS, point your FiveM scripts at the REST API, and your dispatch screens will light up on their own.

---

## Features

- **Live dispatch board** – Active calls with priority color bar, assigned units, location, caller, and notes.
- **Units board** – Real-time status tiles (`AVAILABLE`, `DISPATCHED`, `ENROUTE`, `ONSCENE`, `OOS`) with one-click status changes.
- **Automated call generator** – Random calls drawn from your enabled call natures at a tunable cadence (defaults to 60–240 s).
- **Smart auto-assignment** – Picks the right unit types per category (ENGINE/LADDER/RESCUE for FIRE, MEDIC for EMS, etc.).
- **80+ pre-seeded call natures** – EMS, LEO assists, and FIRE codes from your spec are loaded out of the box. Add/Edit/Delete from the UI.
- **Audio + on-screen alerts** – Priority-aware tones and toast notifications when a call drops.
- **Call history** – Closed calls archived with timestamps and assigned units.
- **REST API + WebSocket** – Trigger calls from FiveM, build companion MDTs, or pipe to Discord.
- **No accounts / no setup ceremony** – SQLite file, single `npm start`.

---

## Quick start

```bash
npm install
npm start
# open http://localhost:3000
```

Optional env vars:

- `PORT` – HTTP port (default `3000`)

Data is stored in `data/dispatch.db` (SQLite). Back it up or delete it to reset.

---

## Default fire department units

| Callsign | Type      |
|----------|-----------|
| E-1 … E-3 | ENGINE    |
| L-1, L-2  | LADDER    |
| R-1       | RESCUE    |
| M-1 … M-3 | MEDIC     |
| BC-1      | BATTALION |
| HZ-1      | HAZMAT    |
| BR-1      | BRUSH     |

Add/edit/remove anything in the **Units** tab.

---

## Priorities

| Priority | Use case                              |
|----------|---------------------------------------|
| **P1**   | Life-threatening – structure fire, cardiac arrest, GSW |
| **P2**   | Urgent but stable                     |
| **P3**   | Non-emergent                          |
| **P4**   | Service / move-up / non-emergency     |

The auto-assigner respects `units_req` on each nature (e.g. `FIRE-STR-C` is set to 5 units, `FIRE-HR` to 6).

---

## FiveM integration

Anywhere in your FiveM server-side Lua, hit the REST API to drop a call. The dispatch board updates within milliseconds.

### Trigger a call from FiveM (Lua)

```lua
-- Requires the standard PerformHttpRequest server-side native.
local function dispatch(natureCode, location, caller, notes)
    PerformHttpRequest("http://YOUR-HOST:3000/api/calls", function(err, text, headers)
        print(("[dispatch] %s -> %s"):format(natureCode, text))
    end, "POST", json.encode({
        nature_code = natureCode,
        location    = location,
        caller      = caller,
        notes       = notes,
    }), { ["Content-Type"] = "application/json" })
end

-- Example: when a fire prop is ignited
RegisterServerEvent("yourScript:structureFire")
AddEventHandler("yourScript:structureFire", function(addr)
    local src = source
    local playerName = GetPlayerName(src)
    dispatch("FIRE-STR-R", addr, playerName, "Reported by player in-game")
end)
```

### Available REST endpoints

| Method | Path                              | Purpose                                      |
|--------|-----------------------------------|----------------------------------------------|
| GET    | `/api/calls`                      | List active calls                            |
| GET    | `/api/calls/closed?limit=100`     | List closed calls                            |
| POST   | `/api/calls`                      | Create a call (`nature_code` required)       |
| POST   | `/api/calls/generate`             | Force-generate one random call               |
| POST   | `/api/calls/:id/close`            | Close a call & free its units                |
| POST   | `/api/calls/:id/assign`           | Body `{unit_id}` – add a unit                |
| POST   | `/api/calls/:id/unassign`         | Body `{unit_id}` – remove a unit             |
| GET    | `/api/units`                      | List all units                               |
| POST   | `/api/units`                      | Create a unit                                |
| PUT    | `/api/units/:id`                  | Update callsign/type/status                  |
| DELETE | `/api/units/:id`                  | Delete a unit                                |
| GET    | `/api/natures`                    | List call natures                            |
| POST   | `/api/natures`                    | Create a nature                              |
| PUT    | `/api/natures/:code`              | Update a nature                              |
| DELETE | `/api/natures/:code`              | Delete a nature                              |
| GET    | `/api/settings`                   | Get settings                                 |
| PUT    | `/api/settings`                   | Update settings                              |

### Subscribe to live updates (Socket.IO)

Any browser or Node client can connect to `ws://host:3000` and receive:

- `state` – full snapshot `{ calls, units, settings }` on connect + after any change
- `call:new` – `{ id, call_number, nature_code, nature_name, priority, category }`
- `call:closed` – `{ id }`
- `history` – `{ closed: [...] }`

### Sample `curl` to drop a call

```bash
curl -X POST http://localhost:3000/api/calls \
  -H "Content-Type: application/json" \
  -d '{"nature_code":"FIRE-STR-R","location":"4 Grove St","caller":"CJ"}'
```

---

## Settings (Settings tab)

| Setting                              | Default | Notes |
|--------------------------------------|---------|-------|
| Auto-generate calls                  | On      | Master switch for the random call generator. |
| Min seconds between calls            | 60      | Lower bound of the random interval. |
| Max seconds between calls            | 240     | Upper bound of the random interval. |
| Auto-assign units                    | On      | When off, calls drop in `PENDING` until you assign manually. |
| Auto-close stale calls after (s)     | 900     | 0 disables. Frees units automatically. |

---

## Tech stack

- **Backend:** Node.js, Express, Socket.IO, `better-sqlite3`
- **Frontend:** Vanilla HTML / CSS / JS (no build step)
- **Storage:** SQLite (file in `data/`)

---

## Roadmap ideas

- Discord webhook on call dispatch
- Map view with GTA street coordinates
- Per-station view (filter by unit)
- Mobile MDT view for in-game tablets
