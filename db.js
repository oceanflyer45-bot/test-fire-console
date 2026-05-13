const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'dispatch.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS natures (
  code        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,   -- EMS | LEO | FIRE
  priority    INTEGER NOT NULL DEFAULT 2, -- 1 highest .. 4 lowest
  units_req   INTEGER NOT NULL DEFAULT 1, -- recommended # units
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS units (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  callsign    TEXT NOT NULL UNIQUE,
  type        TEXT NOT NULL,   -- ENGINE | LADDER | RESCUE | MEDIC | BATTALION | HAZMAT | BRUSH | OTHER
  status      TEXT NOT NULL DEFAULT 'AVAILABLE', -- AVAILABLE | DISPATCHED | ENROUTE | ONSCENE | OOS
  active_call_id INTEGER,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS calls (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  call_number TEXT NOT NULL UNIQUE,
  nature_code TEXT NOT NULL,
  nature_name TEXT NOT NULL,
  category    TEXT NOT NULL,
  priority    INTEGER NOT NULL,
  location    TEXT NOT NULL,
  caller      TEXT,
  notes       TEXT,
  status      TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | DISPATCHED | ONSCENE | CLOSED
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at   TEXT
);

CREATE TABLE IF NOT EXISTS call_units (
  call_id     INTEGER NOT NULL,
  unit_id     INTEGER NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (call_id, unit_id),
  FOREIGN KEY (call_id) REFERENCES calls(id) ON DELETE CASCADE,
  FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// -------- Seed default natures --------
const DEFAULT_NATURES = [
  // ---- EMS ----
  ['EMS-GEN',          'General Medical Emergency',          'EMS',  2, 1],
  ['EMS-CARD',         'Cardiac Arrest',                     'EMS',  1, 2],
  ['EMS-CP',           'Chest Pain',                         'EMS',  1, 1],
  ['EMS-STROKE',       'Stroke / CVA',                       'EMS',  1, 1],
  ['EMS-RESP',         'Difficulty Breathing',               'EMS',  1, 1],
  ['EMS-ASTH',         'Asthma Attack',                      'EMS',  1, 1],
  ['EMS-SEIZ',         'Seizure',                            'EMS',  1, 1],
  ['EMS-ALL-M',        'Allergic Reaction (Mild)',           'EMS',  3, 1],
  ['EMS-ALL-S',        'Anaphylaxis (Severe)',               'EMS',  1, 1],
  ['EMS-OD-DRUG',      'Overdose (Drugs)',                   'EMS',  1, 1],
  ['EMS-OD-ALC',       'Overdose (Alcohol)',                 'EMS',  2, 1],
  ['EMS-UNCON',        'Unconscious Person',                 'EMS',  1, 1],
  ['EMS-AMS',          'Altered Mental Status',              'EMS',  2, 1],
  ['EMS-FALL-M',       'Fall Injury (Minor)',                'EMS',  3, 1],
  ['EMS-FALL-S',       'Fall Injury (Severe)',               'EMS',  1, 1],
  ['EMS-MVA-NI',       'Motor Vehicle Accident (No Injury)', 'EMS',  3, 1],
  ['EMS-MVA-I',        'Motor Vehicle Accident (Injury)',    'EMS',  2, 2],
  ['EMS-MVA-ENT',      'MVA with Entrapment',                'EMS',  1, 3],
  ['EMS-GSW',          'Gunshot Wound',                      'EMS',  1, 2],
  ['EMS-STAB',         'Stabbing',                           'EMS',  1, 2],
  ['EMS-BURN-M',       'Burn Injury (Minor)',                'EMS',  3, 1],
  ['EMS-BURN-S',       'Burn Injury (Severe)',               'EMS',  1, 2],
  ['EMS-OB-LAB',       'Pregnancy / Labor',                  'EMS',  2, 1],
  ['EMS-OB-COMP',      'OB Complications',                   'EMS',  1, 1],
  ['EMS-PSY',          'Psychiatric / Suicide Attempt',      'EMS',  2, 1],
  ['EMS-INTX',         'Intoxicated Person',                 'EMS',  3, 1],
  ['EMS-HEAT',         'Heat Exhaustion / Heat Stroke',      'EMS',  2, 1],
  ['EMS-HYPO',         'Hypothermia',                        'EMS',  2, 1],
  ['EMS-DRWN',         'Drowning / Near Drowning',           'EMS',  1, 2],
  ['EMS-DOA',          'Dead on Arrival',                    'EMS',  3, 1],
  ['EMS-LIFT',         'Lift Assist',                        'EMS',  4, 1],
  ['EMS-ANX',          'Anxiety / Panic Attack',             'EMS',  3, 1],
  ['EMS-POISON',       'Poisoning / Ingestion',              'EMS',  1, 1],
  ['EMS-SYNCOPE',      'Fainting / Syncope',                 'EMS',  2, 1],
  ['EMS-NOSE',         'Nosebleed (Severe)',                 'EMS',  3, 1],
  ['EMS-DIAB-HYPO',    'Diabetic Emergency (Low Blood Sugar)','EMS', 1, 1],
  ['EMS-DIAB-HYPER',   'Diabetic Emergency (High Blood Sugar)','EMS',2, 1],
  ['EMS-CHILD-CHOKE',  'Child Choking',                      'EMS',  1, 2],
  ['EMS-ADULT-CHOKE',  'Adult Choking',                      'EMS',  1, 1],
  ['EMS-INFANT-MED',   'Infant Medical Emergency',           'EMS',  1, 2],
  ['EMS-PED-MED',      'Pediatric Emergency',                'EMS',  1, 2],
  ['EMS-CRUSH',        'Crush Injury',                       'EMS',  1, 2],
  ['EMS-LIMB',         'Limb Amputation / Severe Injury',    'EMS',  1, 2],

  // ---- LEO assists ----
  ['LEO-SHOT-HRD',     'Shots Fired (Heard)',                'LEO',  2, 1],
  ['LEO-SHOT-AT',      'Shots Fired (At Person)',            'LEO',  1, 2],

  // ---- FIRE ----
  ['FIRE-STR-R',       'Structure Fire (Residential)',       'FIRE', 1, 4],
  ['FIRE-STR-C',       'Structure Fire (Commercial)',        'FIRE', 1, 5],
  ['FIRE-HR',          'High-Rise Fire',                     'FIRE', 1, 6],
  ['FIRE-VEH-O',       'Vehicle Fire (Occupied)',            'FIRE', 1, 2],
  ['FIRE-VEH-U',       'Vehicle Fire (Unoccupied)',          'FIRE', 2, 1],
  ['FIRE-WILD',        'Wildland Fire',                      'FIRE', 1, 4],
  ['FIRE-GRASS',       'Grass Fire',                         'FIRE', 2, 2],
  ['FIRE-BRUSH',       'Brush Fire',                         'FIRE', 2, 2],
  ['FIRE-DUMP',        'Dumpster Fire',                      'FIRE', 3, 1],
  ['FIRE-ELEC',        'Electrical Fire',                    'FIRE', 1, 2],
  ['FIRE-CHIM',        'Chimney Fire',                       'FIRE', 2, 2],
  ['FIRE-KITCH',       'Kitchen Fire',                       'FIRE', 1, 2],
  ['FIRE-ALRM-R',      'Fire Alarm (Residential)',           'FIRE', 3, 1],
  ['FIRE-ALRM-C',      'Fire Alarm (Commercial)',            'FIRE', 3, 2],
  ['FIRE-CO',          'Carbon Monoxide Alarm',              'FIRE', 2, 1],
  ['FIRE-SM-IN',       'Smoke Investigation (Inside)',       'FIRE', 2, 1],
  ['FIRE-SM-OUT',      'Smoke Investigation (Outside)',      'FIRE', 3, 1],
  ['FIRE-GAS-IN',      'Gas Leak (Inside)',                  'FIRE', 1, 2],
  ['FIRE-GAS-OUT',     'Gas Leak (Outside)',                 'FIRE', 2, 1],
  ['FIRE-HAZ-S',       'Hazmat Spill (Small)',               'FIRE', 2, 2],
  ['FIRE-HAZ-L',       'Hazmat Spill (Large)',               'FIRE', 1, 3],
  ['FIRE-FUEL',        'Fuel Spill (Accident)',              'FIRE', 2, 1],
  ['FIRE-CHEM',        'Chemical Odor',                      'FIRE', 2, 1],
  ['FIRE-EXPL',        'Explosion',                          'FIRE', 1, 5],
  ['FIRE-FWKS',        'Fireworks Complaint',                'FIRE', 4, 1],
  ['FIRE-PWR-WF',      'Downed Line (With Fire)',            'FIRE', 1, 2],
  ['FIRE-PWR-NF',      'Downed Line (No Fire)',              'FIRE', 2, 1],
  ['FIRE-ELEV',        'Elevator Rescue',                    'FIRE', 2, 1],
  ['FIRE-TRAP',        'Vehicle Entrapment (Non-Fire)',      'FIRE', 1, 2],
  ['FIRE-RESC-HA',     'High Angle Rescue',                  'FIRE', 1, 3],
  ['FIRE-RESC-CS',     'Confined Space Rescue',              'FIRE', 1, 3],
  ['FIRE-WATER',       'Water Rescue',                       'FIRE', 1, 2],
  ['FIRE-ICE',         'Ice Rescue',                         'FIRE', 1, 2],
  ['FIRE-SAR',         'Search & Rescue (Wilderness)',       'FIRE', 2, 2],
  ['FIRE-MU-P',        'Move Up Pumper',                     'FIRE', 4, 1],
  ['FIRE-MU-L',        'Move Up Ladder',                     'FIRE', 4, 1],
  ['FIRE-MU-R',        'Move Up Rescue',                     'FIRE', 4, 1],
  ['FIRE-RESC-COLLAPSE','Structural Collapse',               'FIRE', 1, 5],
  ['FIRE-RESC-TRENCH', 'Trench Rescue',                      'FIRE', 1, 3],
  ['FIRE-RESC-LIFT',   'Stuck Elevator / Lift',              'FIRE', 3, 1],
  ['FIRE-BIO',         'Biological Hazmat',                  'FIRE', 1, 3],
  ['FIRE-RAD',         'Radiological Hazmat',                'FIRE', 1, 3],
];

const seedNature = db.prepare(
  `INSERT OR IGNORE INTO natures (code, name, category, priority, units_req)
   VALUES (?, ?, ?, ?, ?)`
);
const insertManyNatures = db.transaction((rows) => {
  for (const r of rows) seedNature.run(...r);
});
if (db.prepare('SELECT COUNT(*) AS n FROM natures').get().n === 0) {
  insertManyNatures(DEFAULT_NATURES);
}

// -------- Seed default fire department units --------
const DEFAULT_UNITS = [
  ['E-1',  'ENGINE'],
  ['E-2',  'ENGINE'],
  ['E-3',  'ENGINE'],
  ['L-1',  'LADDER'],
  ['L-2',  'LADDER'],
  ['R-1',  'RESCUE'],
  ['M-1',  'MEDIC'],
  ['M-2',  'MEDIC'],
  ['M-3',  'MEDIC'],
  ['BC-1', 'BATTALION'],
  ['HZ-1', 'HAZMAT'],
  ['BR-1', 'BRUSH'],
];
const seedUnit = db.prepare(
  `INSERT OR IGNORE INTO units (callsign, type) VALUES (?, ?)`
);
const insertManyUnits = db.transaction((rows) => {
  for (const r of rows) seedUnit.run(...r);
});
if (db.prepare('SELECT COUNT(*) AS n FROM units').get().n === 0) {
  insertManyUnits(DEFAULT_UNITS);
}

// -------- Seed default settings --------
const DEFAULT_SETTINGS = {
  auto_generate_enabled: '1',
  auto_generate_min_seconds: '60',
  auto_generate_max_seconds: '240',
  auto_assign_enabled: '1',
  auto_clear_seconds: '900', // auto-close after 15 min if not closed
};
const seedSetting = db.prepare(
  `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
);
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) seedSetting.run(k, v);

module.exports = db;
