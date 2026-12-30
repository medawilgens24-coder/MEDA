// ============================================================
// Meda — Notifikasyon mesaj ENSTANTANE (Cloudflare Worker, gratis)
// ------------------------------------------------------------
// Aplikasyon Meda a rele Worker sa a touswit apre yon moun voye
// yon mesaj prive oswa yon anons nan kanal Meda a. Worker la:
//   1. verifye jeton Firebase moun ki voye a (ID token),
//   2. li antre pushQueue moun sa a nan lekòl li,
//   3. voye notifikasyon FCM bay destinatè yo (pa janm bay voye a),
//   4. efase antre ki trete yo, retire token ki pa valid ankò.
// Voye GitHub Actions chak 5 minit la rete kòm sekou: antre ki
// deja efase pa voye de fwa.
//
// SEKRE: FCM_SERVICE_ACCOUNT (tout fichye JSON kle sèvis Firebase la)
// dwe mete kòm "Secret" nan Cloudflare (Settings > Variables and
// Secrets). Pa janm mete kle a nan kòd sa a, ni nan chat.
// ============================================================

const PROJECT_ID = "meda-wilgens-groupe-87459";
const RTDB_URL = "https://meda-wilgens-groupe-87459-default-rtdb.firebaseio.com";
const ALLOWED_ORIGINS = [
  "https://medawilgens24-coder.github.io",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
];
const MAX_ENTRIES = 20;          // antre maksimòm pa demann
const RATE_LIMIT = 30;           // demann maksimòm pa minit pa moun
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

const rateMap = new Map();       // uid -> [timestamps]
let jwksCache = { keys: null, at: 0 };
let oauthCache = { token: null, exp: 0 };

function corsHeaders(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}
function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64url(bytes) {
  let bin = "";
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function pemToPkcs8(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "")
                  .replace(/-----END PRIVATE KEY-----/g, "")
                  .replace(/\s+/g, "");
  return b64urlToBytes(body.replace(/\+/g, "-").replace(/\//g, "_"));
}

// --- Verifye jeton Firebase (ID token) moun ki rele a ---
async function verifyIdToken(idToken) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("jeton pa bon fòm");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID) throw new Error("aud pa bon");
  if (payload.iss !== "https://securetoken.google.com/" + PROJECT_ID) throw new Error("iss pa bon");
  if (!payload.exp || payload.exp < now) throw new Error("jeton ekspire");
  if (!payload.sub) throw new Error("pa gen uid");
  if (!jwksCache.keys || Date.now() - jwksCache.at > 3600 * 1000) {
    const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    if (!r.ok) throw new Error("pa ka pran kle Google yo");
    jwksCache = { keys: (await r.json()).keys || [], at: Date.now() };
  }
  const jwk = jwksCache.keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error("kle siyati pa jwenn");
  const key = await crypto.subtle.importKey("jwk", jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("siyati pa bon");
  return payload; // payload.sub = uid, payload.email
}

// --- Jeton OAuth ak kle sèvis la (sekrè Cloudflare) ---
async function getAccessToken(env) {
  if (oauthCache.token && oauthCache.exp > Date.now() + 60000) return oauthCache.token;
  const raw = (env.FCM_SERVICE_ACCOUNT || "").trim();
  if (!raw) throw new Error("FCM_SERVICE_ACCOUNT pa mete nan Cloudflare (verifye non sekrè a: li dwe ekri egzakteman FCM_SERVICE_ACCOUNT, san tradiksyon)");
  let sa;
  try { sa = JSON.parse(raw); }
  catch (e) { throw new Error("FCM_SERVICE_ACCOUNT pa yon JSON valid (pwobableman tradiksyon otomatik te gate l lè w te kole l)"); }
  if (sa.project_id && sa.project_id !== PROJECT_ID) throw new Error("kle a se pou lòt pwojè");
  const now = Math.floor(Date.now() / 1000);
  const enc = o => bytesToB64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc({ alg: "RS256", typ: "JWT" }) + "." + enc({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging " +
           "https://www.googleapis.com/auth/firebase.database " +
           "https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600,
  });
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key,
    new TextEncoder().encode(unsigned));
  const jwt = unsigned + "." + bytesToB64url(new Uint8Array(sig));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + jwt,
  });
  if (!r.ok) throw new Error("OAuth echwe: " + r.status);
  const data = await r.json();
  oauthCache = { token: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return oauthCache.token;
}

async function rtdb(env, method, path, token) {
  const r = await fetch(RTDB_URL + "/" + path + ".json", {
    method, headers: { "Authorization": "Bearer " + token },
  });
  if (method === "GET") {
    if (!r.ok) throw new Error("RTDB GET " + path + " " + r.status);
    return r.json();
  }
  return r.ok;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method === "GET") return json({ ok: true, service: "Meda push worker", secretConfigured: !!(env.FCM_SERVICE_ACCOUNT || "").trim() }, 200, origin);
    if (request.method !== "POST") return json({ ok: false, error: "method" }, 405, origin);

    // 1) Verifye moun ki rele a
    let user;
    try {
      const auth = request.headers.get("Authorization") || "";
      user = await verifyIdToken(auth.replace(/^Bearer\s+/i, ""));
    } catch (e) {
      return json({ ok: false, error: "auth: " + e.message }, 401, origin);
    }
    const uid = user.sub;

    // 2) Limit vitès (pwoteksyon kont abi)
    const nowMs = Date.now();
    const hits = (rateMap.get(uid) || []).filter(t => nowMs - t < 60000);
    if (hits.length >= RATE_LIMIT) return json({ ok: false, error: "rate limit" }, 429, origin);
    hits.push(nowMs); rateMap.set(uid, hits);

    // 3) Lekòl la (fòm strik sèlman)
    let body = {};
    try { body = await request.json(); } catch (e) {}
    const school = String(body.school || "");
    if (!/^(schoolData|schools\/[A-Za-z0-9_-]{1,64})$/.test(school)) {
      return json({ ok: false, error: "school pa bon" }, 400, origin);
    }

    let token;
    try { token = await getAccessToken(env); }
    catch (e) { return json({ ok: false, error: e.message }, 500, origin); }

    // 4) Li lis atant lekòl la; trete SÈLMAN antre moun sa a voye
    // Si lekti a echwe, nou di l klèman olye nou fè tankou pa gen anyen.
    let queue;
    try { queue = (await rtdb(env, "GET", school + "/pushQueue", token)) || {}; }
    catch (e) { return json({ ok: false, error: "pa ka li pushQueue nan Firebase: " + e.message }, 500, origin); }
    const entries = Object.entries(queue)
      .filter(([, e]) => e && typeof e === "object" && String(e.from || "") === uid)
      .slice(0, MAX_ENTRIES);
    if (!entries.length) return json({ ok: true, sent: 0, entries: 0 }, 200, origin);

    // Token destinatè yo: <lekòl>/pushTokens/<uid>/* + pushTokens/<uid> rasin
    const schoolTokens = (await rtdb(env, "GET", school + "/pushTokens", token).catch(() => null)) || {};
    const rootTokens = (await rtdb(env, "GET", "pushTokens", token).catch(() => null)) || {};
    function targetsFor(recipient) {
      const out = [];
      const per = schoolTokens[recipient];
      if (per && typeof per === "object") {
        for (const [k, v] of Object.entries(per)) {
          const tok = v && typeof v === "object" ? v.token : v;
          if (tok) out.push({ tok: String(tok), prune: school + "/pushTokens/" + recipient + "/" + k });
        }
      }
      const root = rootTokens[recipient];
      const rootTok = root && typeof root === "object" ? root.token : root;
      if (rootTok && !out.some(t => t.tok === String(rootTok))) {
        out.push({ tok: String(rootTok), prune: "pushTokens/" + recipient });
      }
      return out;
    }

    let sent = 0, failed = 0, firstError = "";
    for (const [qid, entry] of entries) {
      const path = school + "/pushQueue/" + qid;
      if (typeof entry.ts === "number" && nowMs - entry.ts > MAX_AGE_MS) {
        await rtdb(env, "DELETE", path, token).catch(() => {});
        continue;
      }
      let sentHere = 0, failedHere = 0;
      let to = entry.to || [];
      if (to && typeof to === "object" && !Array.isArray(to)) to = Object.values(to);
      const recipients = [...new Set((to || []).map(String))].filter(u => u && u !== uid);
      const isChannel = !!entry.channel || entry.type === "channel";
      const title = String(entry.title || "💬 Nouvo mesaj Meda").slice(0, 120);
      const text = String(entry.body || "").slice(0, 240);
      for (const recipient of recipients) {
        for (const { tok, prune } of targetsFor(recipient)) {
          const message = { message: {
            token: tok,
            notification: { title, body: text },
            data: {
              type: isChannel ? "channel" : "message",
              channel: isChannel ? "true" : "false",
              teacherId: String(entry.teacherId || ""),
              mid: String(entry.mid || ""),
            },
            android: { priority: "high", ttl: "86400s", notification: {
              channel_id: "messages", icon: "ic_stat_meda", color: "#1877F2",
              default_sound: true, default_vibrate_timings: true,
            } },
          } };
          try {
            const r = await fetch(
              "https://fcm.googleapis.com/v1/projects/" + PROJECT_ID + "/messages:send", {
                method: "POST",
                headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
                body: JSON.stringify(message),
              });
            if (r.ok) { sent++; sentHere++; }
            else {
              failed++; failedHere++;
              const err = await r.text();
              if (!firstError) firstError = "FCM " + r.status + ": " + err.slice(0, 160);
              if ((r.status === 400 || r.status === 404) &&
                  /UNREGISTERED|INVALID_ARGUMENT|not a valid FCM|Requested entity was not found/.test(err)) {
                await rtdb(env, "DELETE", prune, token).catch(() => {});
              }
            }
          } catch (e) { failed++; failedHere++; if (!firstError) firstError = "FCM pa reponn"; }
        }
      }
      // Efase antre a sèlman si omwen yon notifikasyon pase (oswa pa t gen
      // destinatè): si tout echwe, kite l pou voye GitHub 5 minit la re-eseye.
      if (sentHere > 0 || failedHere === 0) {
        await rtdb(env, "DELETE", path, token).catch(() => {});
      }
    }
    return json({ ok: true, sent, failed, entries: entries.length, ...(firstError ? { error: firstError } : {}) }, 200, origin);
  },
};
