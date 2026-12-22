'use strict';
/* Tès inite lojik pi a — san depandans : `npm test` oswa `node --test`. */
const { test } = require('node:test');
const assert = require('node:assert');
const L = require('./logic');

test('kòd lekòl: vid/legacy = istorik, 6 a 8 karaktè, lòt fòma rejte', () => {
  assert.strictEqual(L.normalizeSchoolCode(''), '');
  assert.strictEqual(L.normalizeSchoolCode(undefined), '');
  assert.strictEqual(L.normalizeSchoolCode('legacy'), '');
  assert.strictEqual(L.normalizeSchoolCode(' abc234 '), 'ABC234');
  assert.strictEqual(L.normalizeSchoolCode('ABC'), null);
  assert.strictEqual(L.normalizeSchoolCode('ABC-234'), null);
  assert.strictEqual(L.normalizeSchoolCode(123456), null);
  assert.strictEqual(L.schoolPath(''), 'schoolData');
  assert.strictEqual(L.schoolPath('ABC234'), 'schools/ABC234');
  assert.strictEqual(L.normalizeTeacherCode('xyzw99'), 'XYZW99');
  assert.strictEqual(L.normalizeTeacherCode(''), null);
});

test('lis RTDB array/objè + pwochen kle', () => {
  assert.deepStrictEqual(L.listEntries([{ a: 1 }, null, { b: 2 }]).map((e) => e.key), ['0', '2']);
  assert.deepStrictEqual(L.listEntries({ 0: { a: 1 }, 2: { b: 2 } }).map((e) => e.key), ['0', '2']);
  assert.deepStrictEqual(L.listEntries(null), []);
  assert.strictEqual(L.nextNumericKey(L.listEntries([{ a: 1 }, { b: 2 }])), '2');
  assert.strictEqual(L.nextNumericKey(L.listEntries({ 0: {}, 5: {} })), '6');
  assert.strictEqual(L.nextNumericKey([]), '0');
});

test('username apati imèl, inik', () => {
  const admins = L.listEntries([{ username: 'jean' }, { username: 'jean2' }]);
  assert.strictEqual(L.uniqueUsername('Jean.Pierre@x.com', []), 'jeanpierre');
  assert.strictEqual(L.uniqueUsername('jean@x.com', admins), 'jean3');
});

test('balans + kado byenveni + revoked', () => {
  const wallet = {
    credits: { welcome: { amount: 50 }, a: { amount: 100 } },
    spends: {
      s1: { kind: 'bulletin', amount: 20 },          // elijib kado
      s2: { kind: 'vippass', amount: 500, revoked: true }, // konte kanmenm: aksè retire san ranbousman
      s3: { kind: 'color:rose', amount: 15 },
    },
  };
  const info = L.computeBalance(wallet);
  assert.strictEqual(info.balance, -385); // 150 - 535 (revoked konte, menm jan ak kliyan an)
  assert.strictEqual(info.giftLeft, 30); // 50 - 20
  assert.strictEqual(info.cash, 0);
  // depans elijib ka itilize kado a; lòt pa ka (sou yon balans pozitif)
  const info2 = L.computeBalance({ credits: { welcome: { amount: 50 }, a: { amount: 100 } },
    spends: { s1: { kind: 'bulletin', amount: 20 }, s3: { kind: 'color:rose', amount: 15 } } });
  assert.strictEqual(info2.balance, 115);
  assert.strictEqual(L.canAfford(info2, 115, 'doc'), true);
  assert.strictEqual(L.canAfford(info2, 100, 'vippass'), false); // cash 85 sèlman
  assert.strictEqual(L.canAfford(info2, 85, 'flagpass'), true);
  // ansyen kado 25 G pa limite
  const old = L.computeBalance({ credits: { welcome: { amount: 25 } }, spends: {} });
  assert.strictEqual(old.giftLeft, 0);
  assert.deepStrictEqual(L.computeBalance(null), { balance: 0, giftLeft: 0, cash: 0 });
});

test('validateSpend: kind otorize + pri minimòm + plafon', () => {
  assert.deepStrictEqual(L.validateSpend('doc', 2.5), { kind: 'doc', amount: 2.5 });
  assert.strictEqual(L.validateSpend('vippass', 0.01), null); // pa ka achte VIP bon mache
  assert.deepStrictEqual(L.validateSpend('vippass', 500), { kind: 'vippass', amount: 500 });
  assert.strictEqual(L.validateSpend('color:rose', 14), null);
  assert.deepStrictEqual(L.validateSpend('color:custom', 30), { kind: 'color:custom', amount: 30 });
  assert.strictEqual(L.validateSpend('color:flag', 25), null);
  assert.strictEqual(L.validateSpend('cash', 5), null);
  assert.strictEqual(L.validateSpend('doc', -5), null);
  assert.strictEqual(L.validateSpend('doc', 1001), null);
  assert.strictEqual(L.validateSpend('doc', '2.5'), null);
});

test('woulèt: pwa yo, tiraj, semèn lendi (lè Ayiti)', () => {
  const tot = L.ROULETTE_PRIZES.reduce((a, x) => a + x.w, 0);
  assert.ok(Math.abs(tot - 100) < 0.001, 'total pwa = ' + tot);
  assert.strictEqual(L.pickPrize(0).id, 'doc1');
  assert.strictEqual(L.pickPrize(0.5).id, 'none');
  assert.strictEqual(L.pickPrize(0.999999).id, 'g50');
  // 2026-12-22 se madi -> lendi 2026-12-21 (midi UTC = maten Ayiti)
  assert.strictEqual(L.weekKey(new Date('2026-12-22T12:00:00Z')), '2026-12-21');
  // dimanch 2026-12-27 -> menm semèn; lendi 28 -> nouvo semèn
  assert.strictEqual(L.weekKey(new Date('2026-12-27T12:00:00Z')), '2026-12-21');
  assert.strictEqual(L.weekKey(new Date('2026-12-28T12:00:00Z')), '2026-12-28');
  // 2026-12-22 02:00 UTC = 21 desanm 21:00 Ayiti (lendi) -> semèn 21 an
  assert.strictEqual(L.weekKey(new Date('2026-12-22T02:00:00Z')), '2026-12-21');
});
