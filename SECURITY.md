# MEDA — Sekirite ak deplwaman

## Sa ki chanje (vèsyon 2.26.13.37)

- Pa gen sesyon anonim ankò: done lekòl yo chaje sèlman apre yon vrè koneksyon.
- Kòd lekòl/pwofesè/klas yo jenere ak `crypto.getRandomValues`, 8 karaktè (ansyen kòd 6 karaktè yo kontinye mache).
- Verifikasyon kòd yo, depans kredi yo ak woulèt la pase nan fonksyon sèvè (`functions/`).
- Foto yo pwoteje kont enjeksyon kòd; backup enpòte yo valide epi yon kopi telechaje anvan restorasyon.
- Règ sekirite Realtime Database yo nan `database.rules.json`.
- APK a chaje aplikasyon an lokalman (pa sou GitHub Pages an dirèk), san `cleartext`.

## Lòd deplwaman an (ENPÒTAN — pa chanje lòd la)

1. **Deplwaye fonksyon yo an premye**, depi yon òdinatè ki konekte sou kont Firebase pwopriyetè a:
   `firebase deploy --only functions`
   (Sa mande plan Blaze Firebase la pou fonksyon yo ka kouri.)
2. **Pibliye nouvo kliyan an** (push sou GitHub / nouvo APK) epi kite administratè ak pwofesè ki la deja yo louvri aplikasyon an epi konekte omwen yon fwa. Sa anrejistre lyen `adminSchool`/`teacherSchool` yo, ke règ yo bezwen.
3. **Deplwaye règ yo an dènye**:
   `firebase deploy --only database`
   Si w deplwaye règ yo anvan etap 1–2, koneksyon ak konfigirasyon kont yo ka bloke.
4. Verifye: koneksyon admin, koneksyon pwofesè, yon depans kredi, yon vire woulèt, epi ke yon vizitè san kont pa ka li done lekòl la.

## Sekrè siyati APK release la (GitHub)

Nan repo a: **Settings → Secrets and variables → Actions**, ajoute:

- `ANDROID_KEYSTORE_BASE64` — fichye keystore la ancode an base64
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

San sekrè sa yo, workflow la bati yon APK debug an rezèv (li di l nan log la).
Konsève keystore orijinal la an sekirite: se menm kle a ki dwe siyen tout mizajou yo.
APK debug ki deja enstale yo gen yon lòt siyati: dezenstale yo anvan premye release siyen an.

## Limit ki rete

- Yon pwofesè konekte toujou resevwa tout done lekòl li a nan navigatè a (ekran an kache sa ki pa pou li). Yon separasyon pa wòl mande yon gwo refaktè done yo.
- Kòd lekòl la rete yon envitasyon: moun ki genyen l ka mande vin administratè atravè fonksyon sèvè a. Kenbe l sekrè, chanje l si l koule.
- Peman NatCash la toujou verifye manyèlman pa pwopriyetè a.
