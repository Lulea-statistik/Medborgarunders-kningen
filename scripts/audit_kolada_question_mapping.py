"""Read-only crosswalk audit. No modification of SCB or website data."""
import argparse
import csv
import datetime as dt
import json
import math
import re
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

API = "https://api.kolada.se/v3"
# Explicitly prefer sufficiently strict agreement, allowing rounding to integer percentage points.
ROUNDING = 0.500001
MIN_PAIRS, MIN_REGIONS, MIN_YEARS = 12, 4, 2
PREFERRED = ("2580", "2582", "0780", "1488", "1487", "2180", "2281")
MUNICIPAL = re.compile(r"(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)\d{2}$")
KPI = re.compile(r"[NU]\d{5}$")
STOP = set("att det finns som i till av och eller för med från på en ett den du din ditt dina är kan kunna kommun kommunen kommunens kommunala invånarna invånare om vad har hur inom där man sin sina göra när inkl tex t ex mycket ganska bra dåligt andel procent medborgarundersökningen medborgarundersökning scb".split())

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")

def finite(x):
    return type(x) in (int, float) and math.isfinite(x)

def pages(path):
    """Kolada v3 paginated values API; retries only transient failures."""
    url = API + path
    seen = set()
    for _ in range(300):
        if not url.startswith(API + "/") or url in seen:
            raise RuntimeError("Invalid or cyclic Kolada pagination URL")
        seen.add(url)
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "Lulea-statistik/Medborgarundersokning-mapping"})
                with urllib.request.urlopen(req, timeout=90) as response:
                    payload = json.load(response)
                break
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
                if isinstance(exc, urllib.error.HTTPError) and exc.code not in (429, 500, 502, 503, 504):
                    raise
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
        rows = payload.get("values")
        if not isinstance(rows, list):
            raise RuntimeError("Unknown Kolada API response (values missing)")
        yield from rows
        nxt = payload.get("next_page")
        if not nxt:
            return
        url = urllib.parse.urljoin(url, nxt)
    raise RuntimeError("Kolada pagination limit exceeded")

def metadata():
    candidates = {}
    for term in ("Medborgarundersökning", "Medborgarundersökningen"):
        for item in pages("/kpi?title=" + urllib.parse.quote(term)):
            if KPI.fullmatch(str(item.get("id", ""))) and item.get("title"):
                candidates[item["id"]] = item
    # Ensure that known candidate IDs are included even if the free-text title search excludes them.
    for kid in ("N00667", "N00670"):
        if kid not in candidates:
            for item in pages("/kpi/" + kid):
                if item.get("id") == kid:
                    candidates[kid] = item
    if len(candidates) < 20:
        raise RuntimeError(f"Only {len(candidates)} candidate KPIs returned; check search coverage")
    return candidates

def scb_sample(root):
    cat = read(root / "catalog.json")
    if cat.get("result_policy") != "direct_scb_only_v1":
        raise RuntimeError("SCB dataset must be built with direct-only policy")
    years = sorted(map(str, cat["years"]))
    municipalities = {r for r in cat["regions"] if MUNICIPAL.fullmatch(r) and not r.endswith("00")}
    # Count question/year observations for sampling; no result values are changed.
    all_values = {k: {} for k in cat["questions"]}
    coverage = Counter()
    for year in years:
        for key, q in cat["questions"].items():
            file = q["files"].get(year)
            if not file:
                continue
            cube = read(root / file)
            if "000" not in cube["backgrounds"]:
                continue
            i = cube["backgrounds"].index("000")
            for r, row in cube["regions"].items():
                if r not in municipalities:
                    continue
                try:
                    v, p = row["result"][i], row["provenance"][i]
                except (KeyError, IndexError):
                    continue
                if p == "SCB" and finite(v) and 0 <= v <= 100:
                    all_values[key][(r, year)] = v
                    coverage[r] += 1
    # Prefer the user's comparison municipalities and diversify across counties.
    selected = [r for r in PREFERRED if coverage[r]]
    seen_counties = {r[:2] for r in selected}
    for r in sorted(coverage, key=lambda x: (-coverage[x], x)):
        if len(selected) >= 16:
            break
        if r[:2] not in seen_counties:
            selected.append(r)
            seen_counties.add(r[:2])
    for r in sorted(coverage, key=lambda x: (-coverage[x], x)):
        if len(selected) >= 16:
            break
        if r not in selected:
            selected.append(r)
    if len(selected) < MIN_REGIONS:
        raise RuntimeError("Insufficient SCB municipality sample")
    chosen = set(selected)
    sample = {k: {xy: v for xy, v in vals.items() if xy[0] in chosen} for k, vals in all_values.items()}
    return cat, years, selected, sample

def parse_values(rows, ids, regions, years):
    result = defaultdict(dict)
    for row in rows:
        kid, region, year = str(row.get("kpi")), str(row.get("municipality")), str(row.get("period"))
        if kid not in ids or region not in regions or year not in years:
            continue
        for obs in row.get("values", []):
            # T = total, not men/women. No inference from subgroups.
            v = obs.get("value")
            if obs.get("gender") != "T" or not finite(v):
                continue
            coord = (region, year)
            if coord in result[kid] and result[kid][coord] != v:
                raise RuntimeError(f"Conflicting Kolada values: {kid} {coord}")
            result[kid][coord] = v
    return dict(result)

def kolada_values(candidates, regions, years):
    ids, regs, yrs = set(candidates), set(regions), set(years)
    # Verify batching on known indicators first. If API rejects CSV paths, use
    # the documented municipality/year endpoint and filter the returned KPIs.
    probe = "/data/kpi/N00667,N00670/municipality/" + ",".join(regions[:2]) + "/year/" + ",".join(years)
    try:
        can_batch = bool(parse_values(pages(probe), {"N00667", "N00670"}, regs, yrs))
    except urllib.error.HTTPError as exc:
        if exc.code not in (400, 404, 422):
            raise
        can_batch = False
    rows = []
    if can_batch:
        for i in range(0, len(candidates), 15):
            batch = sorted(candidates)[i:i + 15]
            path = "/data/kpi/" + ",".join(batch) + "/municipality/" + ",".join(regions) + "/year/" + ",".join(years)
            rows.extend(pages(path))
    else:
        print("INFO: CSV endpoint probe had no data or was rejected; using municipality/year endpoint", flush=True)
        for region in regions:
            for year in years:
                rows.extend(row for row in pages(f"/data/municipality/{region}/year/{year}") if str(row.get("kpi")) in ids)
    result = parse_values(rows, ids, regs, yrs)
    if not result:
        raise RuntimeError("No matching total-population Kolada observations")
    return result, "batch" if can_batch else "municipality_year"

def tokens(s):
    # Basic normalization only; similarity is advisory, never sufficient for approval.
    s = re.sub(r"(?<=\w)[-‐‑]\s*(?=\w)", "", s.casefold())
    return {t for t in re.findall(r"[a-zåäö]+", s) if len(t) >= 3 and t not in STOP}

def semantic(q, topic, meta):
    qwords = tokens(q)
    titlewords = tokens(meta.get("title", ""))
    description = str(meta.get("description") or "")
    textwords = titlewords | tokens(description)
    def overlap(a, b):
        return {x for x in a if any(x == y or (min(len(x), len(y)) >= 5 and (x.startswith(y) or y.startswith(x))) for y in b)}
    return {
        "title_overlap": sorted(overlap(qwords, titlewords)),
        "description_overlap": sorted(overlap(qwords, textwords)),
        "topic_overlap": sorted(overlap(tokens(topic), titlewords)),
        "survey_metadata": bool(re.search(r"medborgarundersökning", meta.get("title", "") + " " + description, re.I)),
        "scb_metadata": bool(re.search(r"\bSCB\b|Statistiska centralbyrån", description, re.I))
    }

def evidence(scb, kolada):
    coords = sorted(scb.keys() & kolada.keys())
    diffs = [abs(scb[c] - kolada[c]) for c in coords]
    return {
        "pairs": len(coords), "regions": len({r for r,y in coords}), "years": sorted({y for r,y in coords}),
        "within_0_1_pe": sum(d <= .100001 for d in diffs),
        "within_0_5_pe": sum(d <= ROUNDING for d in diffs),
        "max_abs_pe": round(max(diffs), 6) if diffs else None,
        "mean_abs_pe": round(statistics.mean(diffs), 6) if diffs else None,
        "scb_range_pe": round(max(scb[c] for c in coords)-min(scb[c] for c in coords), 6) if coords else None,
    }

def strong(e):
    return (e["pairs"] >= MIN_PAIRS and e["regions"] >= MIN_REGIONS and len(e["years"]) >= MIN_YEARS
            and e["within_0_5_pe"] == e["pairs"] and e["mean_abs_pe"] <= .3
            and e["scb_range_pe"] >= 3)

def match(cat, sample, candidates, kolada):
    result = []
    for key, q in cat["questions"].items():
        topic = cat.get("tables", {}).get(q["table"], q["table"])
        got = []
        for kid, meta in candidates.items():
            n = evidence(sample[key], kolada.get(kid, {}))
            s = semantic(q.get("scb_label", q["label"]), topic, meta)
            if not n["pairs"] and not s["title_overlap"] and not s["description_overlap"]:
                continue
            got.append({"kolada_id": kid, "kolada_title": meta["title"], "numeric": n, "semantic": s,
                        "strong_numeric": strong(n)})
        def order(x):
            n, s = x["numeric"], x["semantic"]
            return (not x["strong_numeric"], -(n["within_0_5_pe"]/n["pairs"] if n["pairs"] else 0),
                    -n["pairs"], n["mean_abs_pe"] if n["pairs"] else 999,
                    -len(s["title_overlap"]), -len(s["description_overlap"]), x["kolada_id"])
        got.sort(key=order)
        strong_hits = [x for x in got if x["strong_numeric"]]
        # All rows require semantic review before replacing website labels. A
        # numerically unique match is evidence, not an automatic approval.
        unique = strong_hits[0] if len(strong_hits)==1 else None
        status = "unique_numeric_candidate" if unique else "ambiguous_numeric" if strong_hits else "insufficient_numeric" if got else "no_candidate"
        result.append({"scb_key": key, "scb_label": q.get("scb_label", q["label"]), "scb_topic": topic,
                       "scb_years": sorted(q["files"]), "scb_sample_coverage": len(sample[key]),
                       "status": status, "review_required": True, "approved": False,
                       "candidate": unique, "strong_candidates": strong_hits,
                       "alternative_candidates": got[:5]})
    used = Counter(r["candidate"]["kolada_id"] for r in result if r["candidate"])
    for row in result:
        c = row["candidate"]
        if c and used[c["kolada_id"]] > 1:
            row["status"] = "collision_review"
            row["candidate"] = None
    return result

def serial_series(samples):
    return {k: [{"municipality": r, "year": y, "value": v} for (r, y), v in sorted(s.items())] for k, s in samples.items()}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, default=Path("site-data"))
    parser.add_argument("--out", type=Path, default=Path("audit/kolada-mapping"))
    args = parser.parse_args()
    cat, years, regs, sample = scb_sample(args.site)
    candidates = metadata()
    print("KOLADA_METADATA_COUNT", len(candidates), flush=True)
    vals, mode = kolada_values(candidates, regs, years)
    print("KOLADA_DATA_COUNT", len(vals), mode, flush=True)
    rows = match(cat, sample, candidates, vals)
    assert len(rows) == len(cat["questions"]) and len({r["scb_key"] for r in rows}) == len(rows)
    out = args.out
    write(out / "kolada-metadata.json", {"source": API, "retrieved_utc": dt.datetime.now(dt.timezone.utc).isoformat(), "candidates": candidates})
    write(out / "matched-series.json", {"scb": serial_series(sample), "kolada": serial_series(vals)})
    counts = dict(Counter(r["status"] for r in rows))
    report = {"method": "SCB direct total vs Kolada T, same municipality and calendar year; review required",
              "scb_years": years, "municipalities": [{"code": r, "name": cat["regions"][r]} for r in regs],
              "metadata_count": len(candidates), "kolada_series_count": len(vals), "api_mode": mode,
              "thresholds": {"min_pairs": MIN_PAIRS, "min_regions": MIN_REGIONS, "min_years": MIN_YEARS,
                             "max_abs_pe": ROUNDING, "mean_abs_pe": .3, "min_range_pe": 3},
              "counts": counts, "rows": rows}
    write(out / "question-mapping.json", report)
    with (out / "question-mapping.csv").open("w", encoding="utf-8-sig", newline="") as f:
        cols = ["scb_key","scb_topic","scb_label","status","kolada_id","kolada_title","pairs","regions","years","max_abs_pe","mean_abs_pe","approved"]
        writer = csv.DictWriter(f, fieldnames=cols, delimiter=";")
        writer.writeheader()
        for row in rows:
            c = row["candidate"] or {}; e = c.get("numeric", {})
            writer.writerow({**{k: row[k] for k in ("scb_key","scb_topic","scb_label","status","approved")},
                             "kolada_id": c.get("kolada_id"), "kolada_title": c.get("kolada_title"),
                             **{k: e.get(k) for k in ("pairs","regions","max_abs_pe","mean_abs_pe")},
                             "years": ",".join(e.get("years", []))})
    # Log compact, actionable review rows so the next PR can be prepared
    # without extracting a binary archive. Full source metadata stays in the artifact.
    for row in rows:
        c = row["candidate"] or {}
        print("KOLADA_MAPPING", json.dumps({"key":row["scb_key"],"scb":row["scb_label"],"status":row["status"],
              "id":c.get("kolada_id"),"title":c.get("kolada_title"),"numeric":c.get("numeric"),
              "semantic":c.get("semantic"),"alternatives":[{"id":a["kolada_id"],"title":a["kolada_title"],"numeric":a["numeric"]} for a in row["alternative_candidates"][:2]] if not c else []}, ensure_ascii=False), flush=True)
    print("KOLADA_MAPPING_SUMMARY", json.dumps({"questions":len(rows),"counts":counts,"years":years,"sample_municipalities":regs}, ensure_ascii=False), flush=True)

if __name__ == "__main__":
    main()
