'use strict';
/* Fonksyon sèvè MEDA (Firebase Functions v2, Node 20).
   - welcomeGift : kado byenveni otomatik (pa chanje).
   - schoolInfo / claimTeacher / joinSchool / spendCredits / spinRoulette :
     fonksyon callable (onCall) pou kliyan an rele olye l ekri dirèkteman
     nan baz done a. Lojik pi a nan logic.js (testab san Firebase). */
const { onValueCreated } = require('firebase-functions/v2/database');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');
const L = require('./logic');

admin.initializeApp();
const db = () => admin.database();

/* ===================== KADO BYENVENI (jan l te ye) ===================== */
const GIFT = 50;
const TXID = 'BYENVENI-AUTO';
const MAX_AGE_MS = 3 * 86400000;

exports.welcomeGift = onValueCreated(
  { ref: '/paymentRequests/{uid}/welcome' },
  async (event) => {
    const uid = event.params.uid;
    const req = event.data.val() || {};
    const database = db();
    const reqRef = database.ref('paymentRequests/' + uid + '/welcome');
    const reject = (reason) => reqRef.update({ status: 'rejected', reason, verifiedAt: admin.database.ServerValue.TIMESTAMP });
    if (req.status !== 'pending') return;
    if (Number(req.amount) !== GIFT || req.txid !== TXID) return reject('Kado pa valab');
    let user;
    try { user = await admin.auth().getUser(uid); } catch (e) { return reject('Kont pa jwenn'); }
    if (!user.providerData || user.providerData.length === 0) return reject('Kont anonim');
    const created = Date.parse(user.metadata.creationTime);
    if (!created || Date.now() - created > MAX_AGE_MS) return reject('Kont lan pa nouvo');
    const creditRef = database.ref('wallets/' + uid + '/credits/welcome');
    const tx = await creditRef.transaction((cur) =>
      cur === null ? { amount: GIFT, ts: admin.database.ServerValue.TIMESTAMP, by: 'server', req: 'welcome', kind: 'welcome' } : undefined
    );
    if (!tx.committed) return reject('Kado deja bay');
    await reqRef.update({ status: 'verified', verifiedAt: admin.database.ServerValue.TIMESTAMP });
  }
);

/* ===================== ÈD KOMEN ===================== */
const CALL_OPTS = { maxInstances: 10 };

/* Mande yon vrè kont (pa anonim). Retounen {uid, email}. */
function requireUser(request) {
  const auth = request.auth;
  if (!auth || !auth.uid) {
    throw new HttpsError('unauthenticated', 'Ou dwe konekte ak kont ou anvan.');
  }
  const provider = auth.token && auth.token.firebase && auth.token.firebase.sign_in_provider;
  if (provider === 'anonymous') {
    throw new HttpsError('unauthenticated', 'Kont anonim pa otorize pou aksyon sa a. Konekte ak imèl ou.');
  }
  return { uid: auth.uid, email: String((auth.token && auth.token.email) || '').toLowerCase() };
}
function cleanSchoolCode(input) {
  const code = L.normalizeSchoolCode(input);
  if (code === null) throw new HttpsError('invalid-argument', 'Kòd lekòl la pa bon .');
  return code;
}
/* Lekti lejè : non lekòl la + egzistans (san chaje tout done lekòl la). */
async function readSchoolHead(code) {
  const path = L.schoolPath(code);
  const nameSnap = await db().ref(path + '/schoolName').once('value');
  let exists = nameSnap.exists();
  if (!exists) {
    const admSnap = await db().ref(path + '/admins').limitToFirst(1).once('value');
    exists = admSnap.exists();
  }
  const name = nameSnap.exists() && typeof nameSnap.val() === 'string' ? nameSnap.val() : '';
  return { exists, name, path };
}
function newId() { // menm fòma ak uid() nan kliyan an
  return Date.now().toString(36) + crypto.randomBytes(4).toString('hex').slice(0, 6);
}

/* ===================== schoolInfo =====================
   San koneksyon obligatwa. Retounen {exists, name} sèlman. */
exports.schoolInfo = onCall(CALL_OPTS, async (request) => {
  const code = cleanSchoolCode(request.data && request.data.code);
  const head = await readSchoolHead(code);
  return { exists: head.exists, name: head.exists ? head.name : '' };
});

/* ===================== claimTeacher =====================
   {code, schoolCode} -> {teacherId, schoolCode}
   Lye kont konekte a ak pwofesè ki gen kòd sa a, si l poko gen uid. */
exports.claimTeacher = onCall(CALL_OPTS, async (request) => {
  const { uid, email } = requireUser(request);
  const data = request.data || {};
  const code = L.normalizeTeacherCode(data.code);
  if (!code) throw new HttpsError('invalid-argument', 'Kòd pwofesè a pa bon .');
  const schoolCode = cleanSchoolCode(data.schoolCode);
  const path = L.schoolPath(schoolCode);

  const snap = await db().ref(path + '/teachers').once('value');
  const entries = L.listEntries(snap.val());
  const mine = entries.find((e) => e.value.uid === uid);
  const found = entries.find((e) => String(e.value.code || '').toUpperCase() === code);
  if (!found) {
    throw new HttpsError('not-found', 'Kòd sa a pa koresponn ak okenn pwofesè nan lekòl sa a.');
  }
  if (mine && mine.key !== found.key) {
    throw new HttpsError('already-exists', 'Kont sa a deja lye ak yon lòt pwofesè nan lekòl sa a.');
  }
  if (found.value.uid && found.value.uid !== uid) {
    throw new HttpsError('already-exists', 'Kont pou pwofesè sa a deja konfigire — itilize « Konekte » ak imèl ou pito.');
  }
  if (!found.value.uid) {
    // Tranzaksyon sou chan uid a sèlman : de moun pa ka pran menm kòd la.
    const tx = await db().ref(path + '/teachers/' + found.key + '/uid')
      .transaction((cur) => (cur ? undefined : uid));
    if (!tx.committed) {
      const now = (await db().ref(path + '/teachers/' + found.key + '/uid').once('value')).val();
      if (now !== uid) {
        throw new HttpsError('already-exists', 'Kont pou pwofesè sa a deja konfigire — itilize « Konekte » ak imèl ou pito.');
      }
    }
    if (!found.value.email && email) {
      await db().ref(path + '/teachers/' + found.key + '/email').set(email).catch(() => {});
    }
  }
  await db().ref('teacherSchool/' + uid).set(schoolCode);
  return { teacherId: found.value.id || found.key, schoolCode };
});

/* ===================== joinSchool =====================
   {schoolCode, name} -> {schoolName, username}
   Ajoute moun nan kòm administratè lekòl la (kòd lekòl la = envitasyon,
   menm modèl ak kliyan an). Idempotan si uid a deja la. */
exports.joinSchool = onCall(CALL_OPTS, async (request) => {
  const { uid, email } = requireUser(request);
  const data = request.data || {};
  const schoolCode = cleanSchoolCode(data.schoolCode);
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 120) : '';
  if (!name) throw new HttpsError('invalid-argument', 'Ekri non ou.');
  if (!email) throw new HttpsError('failed-precondition', 'Kont sa a pa gen imèl — enposib pou kreye pwofil administratè a.');

  const head = await readSchoolHead(schoolCode);
  if (!head.exists) {
    throw new HttpsError('not-found', 'Pa gen okenn lekòl ak kòd sa a. Verifye kòd la.');
  }

  let outcome = null; // {username} oswa {conflict:true}
  const tx = await db().ref(head.path + '/admins').transaction((cur) => {
    const entries = L.listEntries(cur);
    const existing = entries.find((e) => e.value.uid === uid);
    if (existing) { outcome = { username: existing.value.username || '' }; return undefined; }
    if (entries.some((e) => String(e.value.email || '').toLowerCase() === email)) {
      outcome = { conflict: true }; return undefined;
    }
    const username = L.uniqueUsername(email, entries);
    const entry = { id: newId(), name, username, email, uid };
    outcome = { username };
    const next = {};
    for (const e of entries) next[e.key] = e.value;
    next[L.nextNumericKey(entries)] = entry;
    return next;
  });
  if (outcome && outcome.conflict) {
    throw new HttpsError('already-exists', 'Yon kont deja itilize imèl sa a nan lekòl sa a.');
  }
  if (!tx.committed && !(outcome && outcome.username !== undefined)) {
    throw new HttpsError('internal', 'Pa t ka ajoute w nan lekòl la. Eseye ankò.');
  }
  await db().ref('adminSchool/' + uid).set(schoolCode);
  return { schoolName: head.name, username: outcome.username };
});

/* ===================== spendCredits =====================
   {amount, kind, label?, meta?} -> {ok, balance, giftLeft, spendId}
   Verifye balans lan sou sèvè a (ak règ kado byenveni an) anvan l ekri
   spend la. Pwopriyetè a pase san depans (pa gen spend ki ekri). */
exports.spendCredits = onCall(CALL_OPTS, async (request) => {
  const { uid, email } = requireUser(request);
  const data = request.data || {};
  const valid = L.validateSpend(data.kind, data.amount);
  if (!valid) {
    throw new HttpsError('invalid-argument', 'Depans la pa valab (kind oswa montan pa kòrèk).');
  }
  const label = typeof data.label === 'string' ? data.label.slice(0, 120) : '';
  let meta = null;
  if (data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta)) {
    try { if (JSON.stringify(data.meta).length <= 1000) meta = data.meta; } catch (e) { meta = null; }
  }

  if (email === L.OWNER_EMAIL) {
    const snap = await db().ref('wallets/' + uid).once('value');
    const info = L.computeBalance(snap.val() || {});
    return { ok: true, owner: true, balance: info.balance, giftLeft: info.giftLeft, spendId: null };
  }

  const spendId = db().ref('wallets/' + uid + '/spends').push().key;
  let outcome = null; // {ok, balance, giftLeft}
  const tx = await db().ref('wallets/' + uid).transaction((cur) => {
    const wallet = cur || {};
    const info = L.computeBalance(wallet);
    if (!L.canAfford(info, valid.amount, valid.kind)) {
      outcome = { ok: false, balance: info.balance, giftLeft: info.giftLeft };
      return undefined;
    }
    const spend = { kind: valid.kind, amount: valid.amount, ts: Date.now(), by: 'server' };
    if (label) spend.label = label;
    if (meta) spend.meta = meta;
    wallet.spends = wallet.spends || {};
    wallet.spends[spendId] = spend;
    const after = L.computeBalance(wallet);
    outcome = { ok: true, balance: after.balance, giftLeft: after.giftLeft };
    return wallet;
  });
  if (!tx.committed || !outcome || !outcome.ok) {
    const info = outcome || { balance: 0, giftLeft: 0 };
    throw new HttpsError(
      'failed-precondition',
      'Balans ensifizan pou depans sa a.',
      { balance: info.balance, giftLeft: info.giftLeft }
    );
  }
  return { ok: true, balance: outcome.balance, giftLeft: outcome.giftLeft, spendId };
});

/* ===================== spinRoulette =====================
   {} -> {prizeId, kind, amount, label, short, retry, bonus, invite,
          used, bonusTotal, left, week, winId}
   Tiraj la fèt sou sèvè a (crypto), 10 vire pa semèn (lendi, lè Ayiti),
   retry pa konte, bonus ajoute. Gany ki gen montan ekri nan
   roulette/<uid>/wins ak status 'pending' (pwopriyetè a valide l,
   menm jan ak kliyan an). */
function cryptoRand01() { // 53 bit, menm jan ak rlRand nan kliyan an
  const a = crypto.randomBytes(8);
  const hi = a.readUInt32BE(0), lo = a.readUInt32BE(4);
  return (hi * 2097152 + (lo >>> 11)) / 9007199254740992;
}
exports.spinRoulette = onCall(CALL_OPTS, async (request) => {
  const { uid, email } = requireUser(request);
  if (email === L.OWNER_EMAIL) {
    throw new HttpsError('failed-precondition', 'Pwopriyetè a pa jwe woulèt la.');
  }
  const week = L.weekKey(new Date());
  const prize = L.pickPrize(cryptoRand01());
  const add = prize.retry ? 0 : 1;
  const bon = prize.bonus || 0;

  let state = null;
  const tx = await db().ref('roulette/' + uid + '/weeks/' + week).transaction((cur) => {
    const st = { used: Number(cur && cur.used) || 0, bonus: Number(cur && cur.bonus) || 0 };
    if (st.used >= L.ROULETTE_WEEKLY + st.bonus) { state = st; return undefined; }
    st.used += add;
    st.bonus += bon;
    state = st;
    return st;
  });
  if (!tx.committed) {
    throw new HttpsError('resource-exhausted', 'Ou fini ak vire semèn sa a. Tounen semèn pwochèn!', {
      used: state ? state.used : L.ROULETTE_WEEKLY,
      bonusTotal: state ? state.bonus : 0,
      week,
    });
  }

  let winId = null;
  if (prize.amount) {
    const winRef = db().ref('roulette/' + uid + '/wins').push();
    winId = winRef.key;
    const win = {
      kind: prize.kind, prize: prize.id, amount: prize.amount,
      label: prize.label, week, status: 'pending', ts: Date.now(),
    };
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
      try { await winRef.set(win); lastErr = null; break; } catch (e) { lastErr = e; }
    }
    if (lastErr) winId = null; // vire a konte kanmenm; kliyan an wè winId null
  }

  return {
    prizeId: prize.id,
    kind: prize.kind || null,
    amount: prize.amount || 0,
    label: prize.label,
    short: prize.short,
    retry: !!prize.retry,
    bonus: bon,
    invite: !!prize.invite,
    used: state.used,
    bonusTotal: state.bonus,
    left: Math.max(0, L.ROULETTE_WEEKLY + state.bonus - state.used),
    week,
    winId,
  };
});
