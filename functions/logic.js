'use strict';
/* Lojik pi (san Firebase) pou fonksyon MEDA yo — testab ak `node --test`.
   Valè yo soti nan index.html (kliyan an) : PRICES, GIFT_KINDS,
   ROULETTE_PRIZES, rlWeekKey, uniqueAdminUsername, genCode. */

const OWNER_EMAIL = 'medawilgens24@gmail.com';
const WELCOME_GIFT = 50;
const GIFT_KINDS = ['doc', 'doctype', 'bulletin']; // kado byenveni: bilten/dokiman sèlman
const PRICES = { doc: 2.5, docType: 10, bulletin: 5, palmares: 15, fontDay: 10, vipMonth: 500, color: 15, colorCustom: 30, flagMonth: 25 };

/* ---- Kòd lekòl / pwofesè : 6 a 8 karaktè (genCode nan kliyan an).
   Kòd vid oswa 'legacy' = lekòl istorik la (schoolData). ---- */
function normalizeSchoolCode(input) {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') return null;
  const c = input.trim().toUpperCase();
  if (c === '' || c === 'LEGACY') return '';
  return /^[A-Z0-9]{6,8}$/.test(c) ? c : null; // null = fòma pa bon
}
function normalizeTeacherCode(input) {
  if (typeof input !== 'string') return null;
  const c = input.trim().toUpperCase();
  return /^[A-Z0-9]{6,8}$/.test(c) ? c : null;
}
function schoolPath(code) { return code ? 'schools/' + code : 'schoolData'; }

/* ---- Lis RTDB : yon "array" ka retounen kòm array oswa kòm objè
   {kle: valè} (kle nimerik oswa push). Nou travay ak {key, value}. ---- */
function listEntries(v) {
  if (Array.isArray(v)) {
    const out = [];
    v.forEach((value, i) => { if (value && typeof value === 'object') out.push({ key: String(i), value }); });
    return out;
  }
  if (v && typeof v === 'object') {
    return Object.keys(v)
      .filter((k) => v[k] && typeof v[k] === 'object')
      .map((k) => ({ key: k, value: v[k] }));
  }
  return [];
}
/* Pwochen kle nimerik pou ajoute nan fen lis la san kraze fòma array a. */
function nextNumericKey(entries) {
  let max = -1;
  for (const e of entries) {
    if (/^\d+$/.test(e.key)) max = Math.max(max, parseInt(e.key, 10));
  }
  return String(max + 1);
}
/* Menm règ ak uniqueAdminUsername nan kliyan an. */
function uniqueUsername(email, adminEntries) {
  const base = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '') || 'admin';
  const taken = new Set(adminEntries.map((e) => String(e.value.username || '').toLowerCase()));
  let candidate = base, n = 1;
  while (taken.has(candidate)) { n++; candidate = base + n; }
  return candidate;
}

/* ---- Balans : sòm credits mwens tout spends (revoked ladan l tou:
   revoke = aksè retire san ranbousman, menm règ ak kliyan an).
   giftLeft = pati kado byenveni ki rete, elijib sèlman pou GIFT_KINDS. ---- */
const round2 = (n) => Math.round(n * 100) / 100;
function computeBalance(wallet) {
  const credits = (wallet && wallet.credits) || {};
  const spends = (wallet && wallet.spends) || {};
  let cr = 0, sp = 0, elig = 0;
  for (const k of Object.keys(credits)) {
    const c = credits[k];
    if (c && typeof c === 'object') cr += Number(c.amount) || 0;
  }
  for (const k of Object.keys(spends)) {
    const x = spends[k];
    if (!x || typeof x !== 'object') continue; // revoked = aksè retire san ranbousman (menm jan ak kliyan an)
    const amt = Number(x.amount) || 0;
    sp += amt;
    if (GIFT_KINDS.indexOf(x.kind) >= 0) elig += amt;
  }
  const wc = credits.welcome;
  const giftTotal = (wc && typeof wc === 'object' && Number(wc.amount) >= WELCOME_GIFT) ? Number(wc.amount) : 0;
  const giftLeft = giftTotal ? Math.max(0, round2(giftTotal - elig)) : 0;
  const balance = round2(cr - sp);
  return { balance, giftLeft, cash: Math.max(0, round2(balance - giftLeft)) };
}
/* Yon depans elijib (doc/doctype/bulletin) ka itilize tout balans lan;
   yon depans ki pa elijib pa ka touche pati kado a. */
function canAfford(info, amount, kind) {
  if (GIFT_KINDS.indexOf(kind) >= 0) return amount <= info.balance + 1e-9;
  return amount <= info.balance - info.giftLeft + 1e-9;
}

/* ---- Depans : kind otorize yo (walletSpend nan kliyan an).
   Montan an dwe omwen pri aktyèl la (PRICES) — sinon yon moun ta ka
   achte pas VIP la pou 0,01 G, paske kliyan an aktive pas la dapre
   prezans spend la, pa dapre montan an. Plafon 1000 G pa depans.
   Si pri yo chanje nan kliyan an, mete PRICES isit la ajou tou. ---- */
const SPEND_MIN = {
  doc: PRICES.doc, doctype: PRICES.docType, bulletin: PRICES.bulletin,
  palmares: PRICES.palmares, fontpass: PRICES.fontDay,
  flagpass: PRICES.flagMonth, vippass: PRICES.vipMonth,
};
const SPEND_MAX = 1000;
function validateSpend(kind, amount) {
  if (typeof kind !== 'string' || typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const amt = round2(amount);
  if (amt <= 0 || amt > SPEND_MAX) return null;
  let min = SPEND_MIN[kind];
  if (min === undefined) {
    const m = /^color:([a-z0-9_-]{1,32})$/.exec(kind);
    if (!m || m[1] === 'flag') return null; // drapo a se 'flagpass', pa 'color:flag'
    min = m[1] === 'custom' ? PRICES.colorCustom : PRICES.color;
  }
  if (amt < min - 1e-9) return null;
  return { kind, amount: amt };
}

/* ---- Woulèt : menm pri/pwa ak ROULETTE_PRIZES nan kliyan an
   (liy 6839-6853). Etikèt lajan yo ekri an G (kliyan an ka afiche
   pwòp fòma pa l apati amount la). ---- */
const ROULETTE_WEEKLY = 10;
const ROULETTE_PRIZES = [
  { id: 'doc1',     label: '1 dokiman gratis',                 short: '1 dokiman',    w: 5,     kind: 'doc',      amount: PRICES.doc },
  { id: 'bulletin', label: '1 bilten premium gratis',          short: '1 bilten',     w: 1.5,   kind: 'bulletin', amount: PRICES.bulletin },
  { id: 'none',     label: 'Pa chans fwa sa a',                short: 'Pa chans',     w: 68 },
  { id: 'invite',   label: 'Envite yon zanmi (+2 vire)',       short: 'Envite zanmi', w: 3,     bonus: 2, invite: true },
  { id: 'g5',       label: 'G 5',                              short: 'G 5',          w: 1,     kind: 'cash',     amount: 5 },
  { id: 'color',    label: '1 koulè premium',                  short: '1 koulè',      w: 1,     kind: 'color',    amount: PRICES.color },
  { id: 'retry',    label: 'Eseye ankò (vire a pa konte)',     short: 'Eseye ankò',   w: 15,    retry: true },
  { id: 'doc2',     label: '2 dokiman gratis',                 short: '2 dokiman',    w: 1,     kind: 'doc',      amount: PRICES.doc * 2 },
  { id: 'spins2',   label: '+2 vire bonis',                    short: '+2 vire',      w: 4,     bonus: 2 },
  { id: 'g10',      label: 'G 10',                             short: 'G 10',         w: 0.4,   kind: 'cash',     amount: 10 },
  { id: 'vip',      label: 'Pas VIP (G 500 sou balans)',       short: 'VIP',          w: 1e-11, kind: 'vip',      amount: PRICES.vipMonth },
  { id: 'g25',      label: 'G 25',                             short: 'G 25',         w: 0.08,  kind: 'cash',     amount: 25 },
  { id: 'g50',      label: 'G 50',                             short: 'G 50',         w: 0.02,  kind: 'cash',     amount: 50 },
];
function pickPrize(rand01) {
  const tot = ROULETTE_PRIZES.reduce((a, x) => a + x.w, 0);
  let r = rand01 * tot;
  for (const x of ROULETTE_PRIZES) { if ((r -= x.w) < 0) return x; }
  return ROULETTE_PRIZES.find((x) => x.id === 'none');
}
/* Semèn kòmanse lendi (rlWeekKey nan kliyan an), kalkile nan lè Ayiti
   pou sèvè a (UTC) ak telefòn itilizatè a dakò sou semèn nan. */
function weekKey(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Port-au-Prince', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  const dow = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[get('weekday')];
  const monday = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day')) - dow));
  const z = (n) => String(n).padStart(2, '0');
  return monday.getUTCFullYear() + '-' + z(monday.getUTCMonth() + 1) + '-' + z(monday.getUTCDate());
}

module.exports = {
  OWNER_EMAIL, WELCOME_GIFT, GIFT_KINDS, PRICES,
  normalizeSchoolCode, normalizeTeacherCode, schoolPath,
  listEntries, nextNumericKey, uniqueUsername,
  computeBalance, canAfford, validateSpend, SPEND_MAX,
  ROULETTE_WEEKLY, ROULETTE_PRIZES, pickPrize, weekKey, round2,
};
