/**
 * Seed maya.db with realistic, deterministic Israeli BI data.
 * Run: npm run seed
 */
import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dataDir = join(process.cwd(), 'data');
const dbPath = join(dataDir, 'maya.db');
const schemaPath = join(process.cwd(), 'scripts', 'schema.sql');

// better-sqlite3 creates the .db file but not its parent directory.
mkdirSync(dataDir, { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

const schema = readFileSync(schemaPath, 'utf-8');
db.exec(schema);

// Deterministic PRNG so re-seeds produce identical data
let seed = 42;
const rand = () => {
  seed = (seed * 9301 + 49297) % 233280;
  return seed / 233280;
};
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

// ---------- Sales reps ----------
const reps = [
  { rep_id: 'rep-001', name_en: 'Dana Cohen', name_he: 'דנה כהן', team: 'Enterprise', quota_quarterly_ils: 250_000_000 },
  { rep_id: 'rep-002', name_en: 'Yoav Levi', name_he: 'יואב לוי', team: 'Enterprise', quota_quarterly_ils: 200_000_000 },
  { rep_id: 'rep-003', name_en: 'Rachel Hadar', name_he: 'רחל הדר', team: 'Mid-market', quota_quarterly_ils: 150_000_000 },
  { rep_id: 'rep-004', name_en: 'David Mizrahi', name_he: 'דוד מזרחי', team: 'Mid-market', quota_quarterly_ils: 150_000_000 },
  { rep_id: 'rep-005', name_en: 'Tamar Friedman', name_he: 'תמר פרידמן', team: 'SMB', quota_quarterly_ils: 80_000_000 },
];
const repStmt = db.prepare('INSERT INTO sales_reps VALUES (?, ?, ?, ?, ?)');
for (const r of reps) repStmt.run(r.rep_id, r.name_en, r.name_he, r.team, r.quota_quarterly_ils);

// ---------- Accounts ----------
const accountPool = [
  { name_en: 'Bank Leumi', name_he: 'בנק לאומי', industry: 'Banking', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'Bank Hapoalim', name_he: 'בנק הפועלים', industry: 'Banking', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'Israel Aerospace Industries', name_he: 'התעשייה האווירית', industry: 'Defense', region: 'Central', size: 'enterprise' },
  { name_en: 'Teva Pharmaceutical', name_he: 'טבע תעשיות פרמצבטיות', industry: 'Pharma', region: 'Central', size: 'enterprise' },
  { name_en: 'Check Point Software', name_he: 'צ׳ק פוינט', industry: 'Tech', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'Strauss Group', name_he: 'שטראוס', industry: 'Food', region: 'Central', size: 'enterprise' },
  { name_en: 'Shufersal', name_he: 'שופרסל', industry: 'Retail', region: 'Central', size: 'enterprise' },
  { name_en: 'Mobileye', name_he: 'מובילאיי', industry: 'Tech', region: 'Jerusalem', size: 'enterprise' },
  { name_en: 'Clalit Health Services', name_he: 'כללית', industry: 'Healthcare', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'Wix.com', name_he: 'וויקס', industry: 'Tech', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'Tnuva', name_he: 'תנובה', industry: 'Food', region: 'North', size: 'mid' },
  { name_en: 'Osem', name_he: 'אסם', industry: 'Food', region: 'North', size: 'mid' },
  { name_en: 'Delek Group', name_he: 'דלק', industry: 'Energy', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Bezeq', name_he: 'בזק', industry: 'Telecom', region: 'Tel Aviv', size: 'enterprise' },
  { name_en: 'El Al Israel Airlines', name_he: 'אל על', industry: 'Aviation', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Discount Bank', name_he: 'בנק דיסקונט', industry: 'Banking', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Migdal Insurance', name_he: 'מגדל', industry: 'Insurance', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Phoenix Insurance', name_he: 'הפניקס', industry: 'Insurance', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Harel Insurance', name_he: 'הראל', industry: 'Insurance', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Bank Massad', name_he: 'בנק מסד', industry: 'Banking', region: 'Tel Aviv', size: 'small' },
  { name_en: 'Hilan Tech', name_he: 'חילן טק', industry: 'Tech', region: 'Central', size: 'mid' },
  { name_en: 'Matrix IT', name_he: 'מטריקס', industry: 'Tech', region: 'Central', size: 'mid' },
  { name_en: 'Ness Technologies', name_he: 'נס טכנולוגיות', industry: 'Tech', region: 'Tel Aviv', size: 'mid' },
  { name_en: 'Sano-Bruno', name_he: 'סנו', industry: 'Consumer Goods', region: 'Central', size: 'small' },
  { name_en: 'Tara Dairy', name_he: 'מחלבות תרה', industry: 'Food', region: 'North', size: 'small' },
];
const accountStmt = db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?, ?, ?)');
accountPool.forEach((a, i) => {
  const id = `acc-${String(i + 1).padStart(3, '0')}`;
  accountStmt.run(id, a.name_en, a.name_he, a.industry, a.region, a.size);
});

// ---------- Deals ----------
const stages = ['qualified', 'proposal', 'negotiation', 'closing', 'won', 'lost'];
const stageWeights = [0.20, 0.30, 0.20, 0.10, 0.15, 0.05];
const stageProb: Record<string, number> = { qualified: 25, proposal: 45, negotiation: 70, closing: 90, won: 100, lost: 0 };

const dealNames = [
  'Q3 expansion', 'Annual renewal', 'New deployment', 'Multi-year contract',
  'Pilot program', 'Platform migration', 'License upgrade', 'Premium support',
  'Implementation services', 'Enterprise rollout',
];

function weightedStage(): string {
  let r = rand();
  for (let i = 0; i < stages.length; i++) {
    r -= stageWeights[i];
    if (r <= 0) return stages[i];
  }
  return stages[0];
}

const dealStmt = db.prepare('INSERT INTO deals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const dealCount = 200;
// Keep in sync with DEMO_DATE in lib/db.ts — all relative-time queries at runtime
// anchor on that constant, so changing one without the other breaks demand windows.
const today = new Date('2026-05-23');
const fmtDate = (d: Date) => d.toISOString().split('T')[0];

for (let i = 0; i < dealCount; i++) {
  const dealId = `deal-${String(i + 1).padStart(4, '0')}`;
  const accountIdx = randInt(0, accountPool.length - 1);
  const accountId = `acc-${String(accountIdx + 1).padStart(3, '0')}`;
  const repId = pick(reps).rep_id;
  const stage = weightedStage();
  const value = randInt(20_000_00, 800_000_00); // 20K-800K ILS (in agorot)
  const probability = stageProb[stage];

  const daysAgo = randInt(5, 180);
  const createdAt = new Date(today);
  createdAt.setDate(createdAt.getDate() - daysAgo);

  const lastActivityDaysAgo = randInt(0, Math.min(daysAgo, 30));
  const lastActivity = new Date(today);
  lastActivity.setDate(lastActivity.getDate() - lastActivityDaysAgo);

  const expectedClose = new Date(today);
  expectedClose.setDate(expectedClose.getDate() + randInt(-30, 90));

  let notes: string | null = null;
  if (stage === 'negotiation' && rand() < 0.4) notes = 'Awaiting legal review on customer side';
  else if (stage === 'closing' && rand() < 0.3) notes = 'Pending CFO sign-off';
  else if (stage === 'lost' && rand() < 0.5) notes = pick(['Lost to incumbent', 'Budget cut', 'Timing not right']);

  dealStmt.run(
    dealId, accountId, repId, pick(dealNames), stage, value, probability,
    fmtDate(createdAt), fmtDate(lastActivity), fmtDate(expectedClose), notes,
  );
}

// ---------- Suppliers ----------
const suppliers = [
  { supplier_id: 'sup-001', name_en: 'BlueParts Ltd', name_he: 'בלופארטס בע״מ', country: 'Israel', lead_time_days: 7, otif_pct: 92 },
  { supplier_id: 'sup-002', name_en: 'TechComponents Israel', name_he: 'טכקומפוננטס ישראל', country: 'Israel', lead_time_days: 5, otif_pct: 88 },
  { supplier_id: 'sup-003', name_en: 'Shenzhen Industrial', name_he: 'שנזן אינדסטריאל', country: 'China', lead_time_days: 35, otif_pct: 74 },
  { supplier_id: 'sup-004', name_en: 'Munich Precision GmbH', name_he: 'מינכן פרסיז׳ן', country: 'Germany', lead_time_days: 21, otif_pct: 96 },
  { supplier_id: 'sup-005', name_en: 'Haifa Industries', name_he: 'תעשיות חיפה', country: 'Israel', lead_time_days: 4, otif_pct: 95 },
  { supplier_id: 'sup-006', name_en: 'Negev Manufacturing', name_he: 'נגב תעשיות', country: 'Israel', lead_time_days: 6, otif_pct: 89 },
  { supplier_id: 'sup-007', name_en: 'Pacific Components Inc', name_he: 'פסיפיק קומפוננטס', country: 'USA', lead_time_days: 14, otif_pct: 91 },
  { supplier_id: 'sup-008', name_en: 'Istanbul Metalwork', name_he: 'איסטנבול מטל', country: 'Turkey', lead_time_days: 12, otif_pct: 81 },
];
const supStmt = db.prepare('INSERT INTO suppliers VALUES (?, ?, ?, ?, ?, ?)');
for (const s of suppliers) supStmt.run(s.supplier_id, s.name_en, s.name_he, s.country, s.lead_time_days, s.otif_pct);

// ---------- Inventory ----------
const inventoryItems = [
  { sku: 'AR-4421', en: 'Pressure valve · 1/2"', he: 'שסתום לחץ · 1/2"', cat: 'Hydraulics', cost: 15_400 },
  { sku: 'AR-5532', en: 'Steel coupling · 3/4"', he: 'מצמד פלדה · 3/4"', cat: 'Hydraulics', cost: 8_900 },
  { sku: 'AR-7710', en: 'Flange gasket · standard', he: 'אטם פלנג׳ · סטנדרטי', cat: 'Seals', cost: 2_300 },
  { sku: 'AR-1102', en: 'Hydraulic hose · 2m', he: 'צינור הידראולי · 2 מטר', cat: 'Hydraulics', cost: 32_500 },
  { sku: 'AR-3340', en: 'Ball bearing · 25mm', he: 'מיסב כדורי · 25 מ״מ', cat: 'Bearings', cost: 4_700 },
  { sku: 'AR-8821', en: 'Servo motor · 24V', he: 'מנוע סרוו · 24V', cat: 'Motors', cost: 187_000 },
  { sku: 'AR-2205', en: 'Power supply · 500W', he: 'ספק כוח · 500W', cat: 'Electrical', cost: 62_000 },
  { sku: 'AR-6688', en: 'Control board · v3', he: 'לוח בקרה · v3', cat: 'Electronics', cost: 145_000 },
  { sku: 'AR-9911', en: 'Display panel · 7"', he: 'פאנל תצוגה · 7 אינץ׳', cat: 'Electronics', cost: 89_000 },
  { sku: 'AR-4400', en: 'Stainless bolt · M8x40', he: 'בורג נירוסטה · M8x40', cat: 'Fasteners', cost: 180 },
  { sku: 'AR-4401', en: 'Stainless nut · M8', he: 'אום נירוסטה · M8', cat: 'Fasteners', cost: 70 },
  { sku: 'AR-5500', en: 'Rubber gasket · 50mm', he: 'אטם גומי · 50 מ״מ', cat: 'Seals', cost: 1_200 },
];

const invStmt = db.prepare('INSERT INTO inventory VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
const skuList: string[] = [];
for (const item of inventoryItems) {
  skuList.push(item.sku);
  // Some SKUs deliberately low / out of stock for interesting demos
  let onHand: number;
  let reorderPoint: number;
  if (item.sku === 'AR-4421') { onHand = 12; reorderPoint = 60; }
  else if (item.sku === 'AR-5532') { onHand = 7; reorderPoint = 40; }
  else if (item.sku === 'AR-7710') { onHand = 38; reorderPoint = 80; }
  else { onHand = randInt(40, 400); reorderPoint = Math.floor(onHand * 0.3); }
  invStmt.run(
    item.sku, item.en, item.he, item.cat,
    onHand, reorderPoint, Math.floor(reorderPoint * 0.5),
    item.cost, pick(suppliers).supplier_id,
  );
}

// ---------- Purchase orders ----------
const poStmt = db.prepare('INSERT INTO purchase_orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const poStatuses = ['pending_approval', 'approved', 'shipped', 'received', 'late', 'cancelled'];
const poStatusWeights = [0.15, 0.20, 0.25, 0.25, 0.10, 0.05];

function weightedStatus(): string {
  let r = rand();
  for (let i = 0; i < poStatuses.length; i++) {
    r -= poStatusWeights[i];
    if (r <= 0) return poStatuses[i];
  }
  return poStatuses[0];
}

// Make sure we have a late PO for AR-7710 — used in the portfolio demo
poStmt.run(
  'PO-22918', 'sup-001', 'AR-7710', 500, 2_300, 'late',
  'D.Levi', fmtDate(new Date(today.getTime() - 18 * 86400_000)),
  fmtDate(new Date(today.getTime() - 11 * 86400_000)), null,
);

for (let i = 1; i <= 30; i++) {
  const poId = `PO-${String(22918 + i).padStart(5, '0')}`;
  const status = weightedStatus();
  const sku = pick(skuList);
  const supplier = pick(suppliers);
  const quantity = randInt(50, 1000);
  const unitCost = randInt(50, 200_000);

  const orderedDaysAgo = randInt(2, 45);
  const orderedAt = new Date(today);
  orderedAt.setDate(orderedAt.getDate() - orderedDaysAgo);

  const expectedAt = new Date(orderedAt);
  expectedAt.setDate(expectedAt.getDate() + supplier.lead_time_days);

  let receivedAt: string | null = null;
  if (status === 'received') {
    const received = new Date(expectedAt);
    received.setDate(received.getDate() + randInt(-2, 5));
    receivedAt = fmtDate(received);
  }

  const approver = status !== 'pending_approval' ? pick(['D.Levi', 'R.Hadar', 'A.Cohen']) : null;
  poStmt.run(poId, supplier.supplier_id, sku, quantity, unitCost, status, approver,
    fmtDate(orderedAt), fmtDate(expectedAt), receivedAt);
}

// ---------- Daily movements ----------
const movStmt = db.prepare('INSERT INTO daily_movements (sku, movement_date, units_out, units_in) VALUES (?, ?, ?, ?)');
for (const sku of skuList) {
  for (let d = 30; d >= 0; d--) {
    const date = new Date(today);
    date.setDate(date.getDate() - d);
    // Recent demand spike on AR-4421 to make the diagnosis demo real
    let unitsOut: number;
    if (sku === 'AR-4421' && d <= 7) unitsOut = randInt(15, 28);
    else if (sku === 'AR-5532' && d <= 5) unitsOut = randInt(8, 14);
    else unitsOut = randInt(0, 10);
    const unitsIn = rand() < 0.1 ? randInt(50, 200) : 0;
    movStmt.run(sku, fmtDate(date), unitsOut, unitsIn);
  }
}

const counts = {
  accounts: db.prepare('SELECT COUNT(*) as c FROM accounts').get() as { c: number },
  deals: db.prepare('SELECT COUNT(*) as c FROM deals').get() as { c: number },
  inventory: db.prepare('SELECT COUNT(*) as c FROM inventory').get() as { c: number },
  suppliers: db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as { c: number },
  pos: db.prepare('SELECT COUNT(*) as c FROM purchase_orders').get() as { c: number },
  movements: db.prepare('SELECT COUNT(*) as c FROM daily_movements').get() as { c: number },
};

console.log('Seed complete:');
console.log(`  accounts:   ${counts.accounts.c}`);
console.log(`  deals:      ${counts.deals.c}`);
console.log(`  inventory:  ${counts.inventory.c}`);
console.log(`  suppliers:  ${counts.suppliers.c}`);
console.log(`  POs:        ${counts.pos.c}`);
console.log(`  movements:  ${counts.movements.c}`);

// Collapse WAL into the .db file and switch the file's journal mode to
// DELETE so the .db is self-contained. On Vercel (readonly filesystem)
// SQLite can't write to a -shm/-wal companion, so the DB has to be a
// single file at deploy time.
db.pragma('wal_checkpoint(TRUNCATE)');
db.pragma('journal_mode = DELETE');

db.close();
