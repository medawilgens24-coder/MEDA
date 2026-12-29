#!/usr/bin/env python3
"""Voye notifikasyon push mesaj MEDA yo (menm lè aplikasyon an fèmen).

Kouri nan GitHub Actions chak 5 minit (workflow message-push.yml).
Li li « pushQueue » chak lekòl nan RTDB (schools/<id>/pushQueue ak
schoolData/pushQueue), rezoud token chak destinatè
(<lekòl>/pushTokens/<uid>/* + pushTokens/<uid> nan rasin lan),
voye FCM HTTP v1, efase antre ki trete yo, epi retire token ki pa
valid ankò. Moun ki voye mesaj la pa janm resevwa pwòp notifikasyon l.
Kle sèvis la rete nan GitHub Secrets (FCM_SERVICE_ACCOUNT) sèlman.
"""
import json
import os
import sys

PROJECT_ID = "meda-wilgens-groupe-87459"
RTDB_URL = "https://meda-wilgens-groupe-87459-default-rtdb.firebaseio.com"
SCOPES = [
    "https://www.googleapis.com/auth/firebase.messaging",
    "https://www.googleapis.com/auth/firebase.database",
    "https://www.googleapis.com/auth/userinfo.email",
]
MAX_AGE_MS = 7 * 24 * 3600 * 1000  # antre ki pi vye pase 7 jou: efase san voye


def main() -> int:
    raw = os.environ.get("FCM_SERVICE_ACCOUNT", "").strip()
    if not raw:
        print("ERÈ: FCM_SERVICE_ACCOUNT pa defini; notifikasyon mesaj yo PA voye.")
        return 1
    import time

    import requests
    from google.auth.transport.requests import Request
    from google.oauth2 import service_account

    try:
        info = json.loads(raw)
        if info.get("project_id") not in (None, PROJECT_ID):
            print(f"ERÈ: kle a se pou pwojè {info.get('project_id')}, pa {PROJECT_ID}.")
            return 1
        creds = service_account.Credentials.from_service_account_info(info, scopes=SCOPES)
        creds.refresh(Request())
    except Exception as exc:
        print(f"ERÈ: kle sèvis la pa valid ({exc}); notifikasyon mesaj yo PA voye.")
        return 1
    headers = {"Authorization": f"Bearer {creds.token}"}

    def rtdb_get(path):
        r = requests.get(f"{RTDB_URL}/{path}.json", headers=headers, timeout=30)
        r.raise_for_status()
        return r.json()

    def rtdb_delete(path):
        try:
            requests.delete(f"{RTDB_URL}/{path}.json", headers=headers, timeout=30)
        except Exception as exc:
            print(f"  Pa ka efase {path}: {exc}")

    # --- Lekòl yo: schools/<id> + ansyen schoolData ---
    schools = []
    try:
        data = rtdb_get("schools") or {}
        if isinstance(data, dict):
            schools += [f"schools/{sid}" for sid in data.keys()]
    except Exception as exc:
        print(f"Pa ka li schools: {exc}")
    schools.append("schoolData")

    # --- Token rasin yo (pushTokens/<uid>) ---
    root_tokens = {}
    try:
        data = rtdb_get("pushTokens") or {}
        if isinstance(data, dict):
            for uid, v in data.items():
                if isinstance(v, dict) and v.get("token"):
                    root_tokens[uid] = str(v["token"])
                elif isinstance(v, str) and v:
                    root_tokens[uid] = v
    except Exception as exc:
        print(f"Pa ka li pushTokens rasin: {exc}")

    now_ms = int(time.time() * 1000)
    total_sent = total_failed = total_entries = 0

    for school in schools:
        try:
            queue = rtdb_get(f"{school}/pushQueue") or {}
        except Exception as exc:
            print(f"{school}: pa ka li pushQueue ({exc})")
            continue
        if not isinstance(queue, dict) or not queue:
            continue
        # Token lekòl la: <lekòl>/pushTokens/<uid>/<kle> -> {token,...}
        school_tokens = {}
        try:
            data = rtdb_get(f"{school}/pushTokens") or {}
            if isinstance(data, dict):
                for uid, entries in data.items():
                    toks = []
                    if isinstance(entries, dict):
                        for k, v in entries.items():
                            if isinstance(v, dict) and v.get("token"):
                                toks.append((k, str(v["token"])))
                            elif isinstance(v, str) and v:
                                toks.append((k, v))
                    if toks:
                        school_tokens[uid] = toks
        except Exception as exc:
            print(f"{school}: pa ka li pushTokens ({exc})")

        for qid, entry in list(queue.items()):
            total_entries += 1
            path = f"{school}/pushQueue/{qid}"
            if not isinstance(entry, dict):
                rtdb_delete(path)
                continue
            ts = entry.get("ts")
            if isinstance(ts, (int, float)) and now_ms - ts > MAX_AGE_MS:
                print(f"{path}: twò vye, efase san voye.")
                rtdb_delete(path)
                continue
            to = entry.get("to") or []
            if isinstance(to, dict):
                to = list(to.values())
            sender = entry.get("from")
            recipients = [str(u) for u in to if u and str(u) != str(sender)]
            title = str(entry.get("title") or "💬 Nouvo mesaj Meda")[:120]
            body = str(entry.get("body") or "")[:240]
            is_channel = bool(entry.get("channel")) or entry.get("type") == "channel"
            data_payload = {
                "type": "channel" if is_channel else "message",
                "channel": "true" if is_channel else "false",
                "teacherId": str(entry.get("teacherId") or ""),
                "mid": str(entry.get("mid") or ""),
            }
            sent_here = 0
            for uid in recipients:
                targets = []  # (token, prune_path or None)
                for k, tok in school_tokens.get(uid, []):
                    targets.append((tok, f"{school}/pushTokens/{uid}/{k}"))
                if uid in root_tokens and root_tokens[uid] not in [t for t, _ in targets]:
                    targets.append((root_tokens[uid], f"pushTokens/{uid}"))
                if not targets:
                    print(f"  {uid}: okenn aparèy anrejistre.")
                    continue
                for token, prune_path in targets:
                    message = {"message": {
                        "token": token,
                        "notification": {"title": title, "body": body},
                        "data": data_payload,
                        "android": {
                            "priority": "high",
                            "notification": {
                                "channel_id": "messages",
                                "icon": "ic_stat_meda",
                                "color": "#1877F2",
                                "default_sound": True,
                                "default_vibrate_timings": True,
                            },
                        },
                    }}
                    try:
                        r = requests.post(
                            f"https://fcm.googleapis.com/v1/projects/{PROJECT_ID}/messages:send",
                            headers={**headers, "Content-Type": "application/json"},
                            json=message, timeout=30)
                        if r.ok:
                            total_sent += 1
                            sent_here += 1
                        else:
                            total_failed += 1
                            err = r.text[:300]
                            print(f"  Voye echwe ({r.status_code}): {err}")
                            if r.status_code in (400, 404) and (
                                "UNREGISTERED" in err or "INVALID_ARGUMENT" in err
                                or "not a valid FCM" in err or "Requested entity was not found" in err
                            ) and prune_path:
                                print(f"  Token pa valid, retire: {prune_path}")
                                rtdb_delete(prune_path)
                    except Exception as exc:
                        total_failed += 1
                        print(f"  Voye echwe: {exc}")
            print(f"{path}: {sent_here} notifikasyon voye bay {len(recipients)} destinatè.")
            rtdb_delete(path)

    print(f"Rezime: {total_entries} antre trete, {total_sent} voye, {total_failed} echwe.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
