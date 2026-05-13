const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const db = require('./db');

const PORT = Number(process.env.PORT || 3000);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings(key,value) VALUES(?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value`
  ).run(key, String(value));
}
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
function nextCallNumber() {
  const year = new Date().getFullYear().toString().slice(-2);
  const row = db.prepare(
    `SELECT COUNT(*) AS n FROM calls
     WHERE strftime('%Y', created_at) = strftime('%Y','now')`
  ).get();
  const seq = (row.n + 1).toString().padStart(5, '0');
  return `${year}-${seq}`;
}
function listCalls() {
  const calls = db.prepare(
    `SELECT * FROM calls WHERE status != 'CLOSED' ORDER BY priority ASC, id ASC`
  ).all();
  for (const c of calls) {
    c.units = db.prepare(
      `SELECT u.id, u.callsign, u.type, u.status
       FROM units u
       JOIN call_units cu ON cu.unit_id = u.id
       WHERE cu.call_id = ?
       ORDER BY u.callsign`
    ).all(c.id);
  }
  return calls;
}
function listClosedCalls(limit = 100) {
  const calls = db.prepare(
    `SELECT * FROM calls WHERE status = 'CLOSED' ORDER BY id DESC LIMIT ?`
  ).all(limit);
  for (const c of calls) {
    c.units = db.prepare(
      `SELECT u.callsign, u.type
       FROM units u
       JOIN call_units cu ON cu.unit_id = u.id
       WHERE cu.call_id = ?
       ORDER BY u.callsign`
    ).all(c.id);
  }
  return calls;
}
function listUnits() {
  const units = db.prepare(
    `SELECT u.*, c.call_number AS active_call_number
     FROM units u
     LEFT JOIN calls c ON c.id = u.active_call_id
     ORDER BY u.type, u.callsign`
  ).all();
  return units;
}

function broadcastState() {
  io.emit('state', {
    calls: listCalls(),
    units: listUnits(),
    settings: getSettings(),
  });
}
function broadcastHistory() {
  io.emit('history', { closed: listClosedCalls(100) });
}

// ---------- random location/caller generation ----------
const STREETS = [
  'Alta St', 'Adam\'s Apple Blvd', 'Alta Pl', 'Atlee St', 'Banham Canyon Dr',
  'Bay City Ave', 'Bay City Incline', 'Bridge St', 'Capital Blvd',
  'Carcer Way', 'Caesars Pl', 'Calais Ave', 'Carson Ave', 'Conquistador St',
  'Davis Ave', 'Decker St', 'Dorset Dr', 'Dunstable Dr', 'East Joshua Rd',
  'East Mirror Dr', 'Eclipse Blvd', 'Elgin Ave', 'Forum Dr', 'Goma St',
  'Grove St', 'Hawick Ave', 'Hangman Ave', 'Innocence Blvd', 'Integrity Way',
  'Jamestown St', 'Joshua Rd', 'Las Lagunas Blvd', 'Liberty St', 'Lindsay Cir',
  'Lozoya Dr', 'Macdonald St', 'Marathon Ave', 'Meteor St', 'Mirror Park Blvd',
  'Movie Star Way', 'Nikola Ave', 'Olympic Fwy', 'Palomino Ave', 'Paleto Blvd',
  'Power St', 'Prosperity St', 'Roy Lowenstein Blvd', 'San Andreas Ave',
  'Sandcastle Way', 'Senora Way', 'South Mo Milton Dr', 'South Rockford Dr',
  'Strawberry Ave', 'Supply St', 'Tackle St', 'Tinsel Towers', 'Union Rd',
  'Vespucci Blvd', 'Vinewood Park Dr', 'Vinewood Blvd', 'West Eclipse Blvd',
  'West Mirror Dr', 'Whispymound Dr', 'Zancudo Ave',
];
const AREAS = [
  'Downtown Vinewood', 'East Vinewood', 'Mirror Park', 'Strawberry',
  'Davis', 'Chamberlain Hills', 'Rancho', 'La Mesa', 'Vespucci Beach',
  'Del Perro', 'Little Seoul', 'La Puerta', 'Pillbox Hill', 'Burton',
  'Morningwood', 'Rockford Hills', 'Paleto Bay', 'Sandy Shores', 'Grapeseed',
  'Harmony', 'Great Chaparral', 'Tongva Hills', 'Vinewood Hills',
];
const FIRST_NAMES = ['Michael','Franklin','Trevor','Lamar','Amanda','Jimmy','Tracey','Lester','Patricia','Dave','Steve','Wade','Maria','Karen','Mary-Ann','Floyd'];
const LAST_NAMES  = ['De Santa','Clinton','Philips','Davis','Norton','Crest','Phillips','Wong','Madrazo','Jakowski','Hains','Baker'];

function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function randomLocation() {
  return `${randInt(100, 9999)} ${rand(STREETS)}, ${rand(AREAS)}`;
}
function randomCaller() {
  return `${rand(FIRST_NAMES)} ${rand(LAST_NAMES)}`;
}

// ---------- core call/unit operations ----------
function createCall({ nature_code, location, caller, notes }) {
  const nature = db.prepare('SELECT * FROM natures WHERE code=? AND active=1').get(nature_code);
  if (!nature) throw new Error(`Unknown or inactive nature: ${nature_code}`);
  const call_number = nextCallNumber();
  const info = db.prepare(
    `INSERT INTO calls (call_number, nature_code, nature_name, category,
                        priority, location, caller, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    call_number,
    nature.code,
    nature.name,
    nature.category,
    nature.priority,
    location || randomLocation(),
    caller || randomCaller(),
    notes || null
  );
  const callId = info.lastInsertRowid;
  if (getSetting('auto_assign_enabled') === '1') {
    autoAssignUnits(callId, nature);
  }
  io.emit('call:new', { id: callId, call_number, nature_code: nature.code, nature_name: nature.name, priority: nature.priority, category: nature.category });
  broadcastState();
  return callId;
}

function pickUnitsForCategory(category, count) {
  // Preferred unit types per category
  const prefs = {
    FIRE: ['ENGINE','LADDER','RESCUE','BATTALION','HAZMAT','BRUSH','MEDIC'],
    EMS:  ['MEDIC','RESCUE','ENGINE','BATTALION'],
    LEO:  ['MEDIC','ENGINE'],
  }[category] || ['ENGINE','MEDIC','LADDER','RESCUE','BATTALION'];

  const available = db.prepare(
    `SELECT * FROM units WHERE status='AVAILABLE' ORDER BY callsign`
  ).all();

  const chosen = [];
  for (const type of prefs) {
    if (chosen.length >= count) break;
    const candidates = available.filter(
      (u) => u.type === type && !chosen.includes(u)
    );
    if (candidates.length > 0) chosen.push(candidates[0]);
  }
  // backfill with any other available unit
  for (const u of available) {
    if (chosen.length >= count) break;
    if (!chosen.includes(u)) chosen.push(u);
  }
  return chosen;
}

function autoAssignUnits(callId, nature) {
  const call = db.prepare('SELECT * FROM calls WHERE id=?').get(callId);
  if (!call) return;
  const need = Math.max(1, nature.units_req || 1);
  const already = db.prepare('SELECT COUNT(*) AS n FROM call_units WHERE call_id=?').get(callId).n;
  const remaining = need - already;
  if (remaining <= 0) return;
  const picks = pickUnitsForCategory(nature.category, remaining);
  const assign = db.prepare(`INSERT OR IGNORE INTO call_units (call_id, unit_id) VALUES (?, ?)`);
  const updUnit = db.prepare(
    `UPDATE units SET status='DISPATCHED', active_call_id=?, updated_at=datetime('now')
     WHERE id=?`
  );
  const updCall = db.prepare(
    `UPDATE calls SET status=CASE WHEN status='PENDING' THEN 'DISPATCHED' ELSE status END
     WHERE id=?`
  );
  const tx = db.transaction(() => {
    for (const u of picks) {
      assign.run(callId, u.id);
      updUnit.run(callId, u.id);
    }
    if (picks.length > 0) updCall.run(callId);
  });
  tx();
}

function closeCall(callId) {
  const call = db.prepare('SELECT * FROM calls WHERE id=?').get(callId);
  if (!call) return false;
  const assignedUnits = db.prepare(
    `SELECT unit_id FROM call_units WHERE call_id=?`
  ).all(callId).map((r) => r.unit_id);

  const freeUnit = db.prepare(
    `UPDATE units SET status='AVAILABLE', active_call_id=NULL, updated_at=datetime('now')
     WHERE id=?`
  );
  const closeIt = db.prepare(
    `UPDATE calls SET status='CLOSED', closed_at=datetime('now') WHERE id=?`
  );
  const tx = db.transaction(() => {
    for (const uid of assignedUnits) freeUnit.run(uid);
    closeIt.run(callId);
  });
  tx();
  io.emit('call:closed', { id: callId });
  broadcastState();
  broadcastHistory();
  return true;
}

function setUnitStatus(unitId, status) {
  const valid = ['AVAILABLE','DISPATCHED','ENROUTE','ONSCENE','OOS'];
  if (!valid.includes(status)) throw new Error('Invalid status');
  const unit = db.prepare('SELECT * FROM units WHERE id=?').get(unitId);
  if (!unit) throw new Error('Unit not found');

  if (status === 'AVAILABLE' || status === 'OOS') {
    db.prepare(
      `UPDATE units SET status=?, active_call_id=NULL, updated_at=datetime('now') WHERE id=?`
    ).run(status, unitId);
    db.prepare(`DELETE FROM call_units WHERE unit_id=?`).run(unitId);
  } else {
    db.prepare(
      `UPDATE units SET status=?, updated_at=datetime('now') WHERE id=?`
    ).run(status, unitId);
    // If ONSCENE, mark call ONSCENE if not closed
    if (status === 'ONSCENE' && unit.active_call_id) {
      db.prepare(
        `UPDATE calls SET status='ONSCENE' WHERE id=? AND status!='CLOSED'`
      ).run(unit.active_call_id);
    }
  }
  broadcastState();
}

function assignUnitToCall(unitId, callId) {
  const unit = db.prepare('SELECT * FROM units WHERE id=?').get(unitId);
  const call = db.prepare('SELECT * FROM calls WHERE id=? AND status!=\'CLOSED\'').get(callId);
  if (!unit || !call) throw new Error('Unit or call not found');
  const tx = db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO call_units (call_id, unit_id) VALUES (?, ?)`).run(callId, unitId);
    db.prepare(
      `UPDATE units SET status='DISPATCHED', active_call_id=?, updated_at=datetime('now') WHERE id=?`
    ).run(callId, unitId);
    db.prepare(
      `UPDATE calls SET status=CASE WHEN status='PENDING' THEN 'DISPATCHED' ELSE status END WHERE id=?`
    ).run(callId);
  });
  tx();
  broadcastState();
}

function removeUnitFromCall(unitId, callId) {
  db.prepare(`DELETE FROM call_units WHERE call_id=? AND unit_id=?`).run(callId, unitId);
  db.prepare(
    `UPDATE units SET status='AVAILABLE', active_call_id=NULL, updated_at=datetime('now') WHERE id=?`
  ).run(unitId);
  broadcastState();
}

// ---------- automatic call generator ----------
let autoTimer = null;
function scheduleNextAutoCall() {
  if (autoTimer) clearTimeout(autoTimer);
  const enabled = getSetting('auto_generate_enabled') === '1';
  if (!enabled) return;
  const min = Math.max(5, Number(getSetting('auto_generate_min_seconds')) || 60);
  const max = Math.max(min, Number(getSetting('auto_generate_max_seconds')) || 240);
  const delay = randInt(min, max) * 1000;
  autoTimer = setTimeout(() => {
    try {
      const natures = db.prepare(`SELECT code FROM natures WHERE active=1`).all();
      if (natures.length === 0) {
        scheduleNextAutoCall();
        return;
      }
      const pick = rand(natures);
      createCall({ nature_code: pick.code });
    } catch (e) {
      console.error('auto-gen error:', e.message);
    } finally {
      scheduleNextAutoCall();
    }
  }, delay);
}

// ---------- auto-close stale calls ----------
setInterval(() => {
  const ttl = Number(getSetting('auto_clear_seconds')) || 900;
  if (ttl <= 0) return;
  const stale = db.prepare(
    `SELECT id FROM calls
     WHERE status!='CLOSED'
       AND (strftime('%s','now') - strftime('%s', created_at)) > ?`
  ).all(ttl);
  for (const c of stale) closeCall(c.id);
}, 30 * 1000);

// ==================== REST API ====================
const api = express.Router();

// ---- Natures ----
api.get('/natures', (req, res) => {
  const rows = db.prepare(
    `SELECT * FROM natures ORDER BY category, code`
  ).all();
  res.json(rows);
});
api.post('/natures', (req, res) => {
  const { code, name, category, priority = 2, units_req = 1, active = 1 } = req.body || {};
  if (!code || !name || !category) {
    return res.status(400).json({ error: 'code, name and category required' });
  }
  if (!['EMS','LEO','FIRE'].includes(category)) {
    return res.status(400).json({ error: 'category must be EMS, LEO or FIRE' });
  }
  try {
    db.prepare(
      `INSERT INTO natures (code, name, category, priority, units_req, active)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(code, name, category, Number(priority), Number(units_req), active ? 1 : 0);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
api.put('/natures/:code', (req, res) => {
  const { name, category, priority, units_req, active } = req.body || {};
  const existing = db.prepare('SELECT * FROM natures WHERE code=?').get(req.params.code);
  if (!existing) return res.status(404).json({ error: 'not found' });
  db.prepare(
    `UPDATE natures SET
       name      = COALESCE(?, name),
       category  = COALESCE(?, category),
       priority  = COALESCE(?, priority),
       units_req = COALESCE(?, units_req),
       active    = COALESCE(?, active)
     WHERE code = ?`
  ).run(
    name ?? null,
    category ?? null,
    priority != null ? Number(priority) : null,
    units_req != null ? Number(units_req) : null,
    active != null ? (active ? 1 : 0) : null,
    req.params.code
  );
  res.json({ ok: true });
});
api.delete('/natures/:code', (req, res) => {
  db.prepare('DELETE FROM natures WHERE code=?').run(req.params.code);
  res.json({ ok: true });
});

// ---- Units ----
api.get('/units', (req, res) => res.json(listUnits()));
api.post('/units', (req, res) => {
  const { callsign, type = 'OTHER' } = req.body || {};
  if (!callsign) return res.status(400).json({ error: 'callsign required' });
  try {
    db.prepare(`INSERT INTO units (callsign, type) VALUES (?, ?)`).run(callsign, type);
    broadcastState();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
api.put('/units/:id', (req, res) => {
  const { callsign, type, status } = req.body || {};
  const u = db.prepare('SELECT * FROM units WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not found' });
  if (callsign || type) {
    db.prepare(
      `UPDATE units SET
         callsign = COALESCE(?, callsign),
         type     = COALESCE(?, type),
         updated_at = datetime('now')
       WHERE id=?`
    ).run(callsign ?? null, type ?? null, req.params.id);
  }
  if (status) {
    try { setUnitStatus(Number(req.params.id), status); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  broadcastState();
  res.json({ ok: true });
});
api.delete('/units/:id', (req, res) => {
  db.prepare('DELETE FROM units WHERE id=?').run(req.params.id);
  broadcastState();
  res.json({ ok: true });
});

// ---- Calls ----
api.get('/calls', (req, res) => res.json(listCalls()));
api.get('/calls/closed', (req, res) => res.json(listClosedCalls(Number(req.query.limit) || 100)));
api.post('/calls', (req, res) => {
  try {
    const id = createCall(req.body || {});
    res.json({ ok: true, id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
api.post('/calls/generate', (req, res) => {
  // generate one random call now
  try {
    const natures = db.prepare(`SELECT code FROM natures WHERE active=1`).all();
    if (natures.length === 0) return res.status(400).json({ error: 'no active natures' });
    const id = createCall({ nature_code: rand(natures).code });
    res.json({ ok: true, id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
api.post('/calls/:id/close', (req, res) => {
  const ok = closeCall(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});
api.post('/calls/:id/assign', (req, res) => {
  const { unit_id } = req.body || {};
  try {
    assignUnitToCall(Number(unit_id), Number(req.params.id));
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/calls/:id/unassign', (req, res) => {
  const { unit_id } = req.body || {};
  removeUnitFromCall(Number(unit_id), Number(req.params.id));
  res.json({ ok: true });
});

// ---- Settings ----
api.get('/settings', (req, res) => res.json(getSettings()));
api.put('/settings', (req, res) => {
  const updates = req.body || {};
  for (const [k, v] of Object.entries(updates)) setSetting(k, v);
  scheduleNextAutoCall();
  broadcastState();
  res.json({ ok: true, settings: getSettings() });
});

app.use('/api', api);

// ---------- Socket.IO ----------
io.on('connection', (socket) => {
  socket.emit('state', {
    calls: listCalls(),
    units: listUnits(),
    settings: getSettings(),
  });
  socket.emit('history', { closed: listClosedCalls(100) });
});

// ---------- start ----------
server.listen(PORT, () => {
  console.log(`FiveM Fire Dispatch listening on http://localhost:${PORT}`);
  scheduleNextAutoCall();
});
