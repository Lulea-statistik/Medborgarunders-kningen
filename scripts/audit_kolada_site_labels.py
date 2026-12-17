"""Audit question names and, optionally, compare a same-source pre-Kolada Pages artifact.

Regular builds validate exact names, source and all generated question references.
The optional baseline comparison must use the SAME raw SCB archive; it allows
only the catalog's label metadata and question labels in two derived JSON files.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import tarfile
import zipfile

from kolada_question_labels import display_label, load_crosswalk, normalize

DERIVED = {"question-character.json", "lulea-findings.json"}
DISPLAY_FILES = DERIVED | {"catalog.json"}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def raw_labels(raw):
    labels = {}
    for entry in read(raw / "manifest.json"):
        data = read(raw / entry["path"])
        dimension = next(d for d in data["id"] if d not in
                         ("Region", "MedBakgrund", "ContentsCode", "Tid"))
        label = data["dimension"][dimension]["category"]["label"][entry["question"]]
        key = entry["table"] + ":" + entry["question"]
        labels.setdefault(key, []).append(label)
    return labels


def verify_catalog(catalog, mapping, raw=None):
    questions = catalog["questions"]
    require(catalog["result_policy"] == "direct_scb_only_v1", "SCB result policy changed")
    require(catalog["question_label_policy"] == "verified_kolada_v1", "Missing label policy")
    counts = Counter({"Kolada": 0, "SCB": 0})
    used = set()
    for key, q in questions.items():
        original = q["scb_label"]
        labels = raw[key] if raw is not None else [original]
        require(original == labels[0], f"{key}: SCB original label changed")
        match = mapping.get(key)
        verified = bool(match and match["status"] == "verified"
                        and {normalize(label) for label in labels}
                        == {normalize(match["scb_label"])})
        if verified:
            expected = (display_label(match["kolada_title"]), "Kolada",
                        match["kolada_id"], match["kolada_title"])
            actual = tuple(q.get(k) for k in ("label", "label_source", "kolada_id", "kolada_title"))
            require(expected == actual, f"{key}: expected verified Kolada title")
            require(q["kolada_id"] not in used, f"{key}: duplicate Kolada ID")
            used.add(q["kolada_id"])
        else:
            require(q["label"] == original and q["label_source"] == "SCB"
                    and "kolada_id" not in q and "kolada_title" not in q,
                    f"{key}: unsafe fallback")
        counts[q["label_source"]] += 1
    if raw is not None:
        require(set(raw) == set(questions), "Raw/catalog question keys differ")
    require(dict(counts) == catalog["question_label_counts"], "Inconsistent source counts")
    return dict(counts)


def question_key(obj, parent, questions):
    return next((k for k in (obj.get("question"), obj.get("id"), parent)
                 if isinstance(k, str) and k in questions), None)


def canonical_derived(data, questions, *, before=False):
    """Replace only verified question label references, preserving other labels and values."""
    count = 0

    def visit(x, parent=None):
        nonlocal count
        if isinstance(x, list):
            return [visit(i) for i in x]
        if isinstance(x, dict):
            key = question_key(x, parent, questions)
            result = {}
            for k, v in x.items():
                if key is not None and k == "label":
                    q = questions[key]
                    expected = q["scb_label"] if before else q["label"]
                    require(v == expected, f"{key}: stale/mismatched derived question title: {v}")
                    result[k] = q["scb_label"]
                    count += 1
                else:
                    result[k] = visit(v, k)
            return result
        return x

    return visit(data), count


def canonical_catalog(current):
    result = dict(current)
    result.pop("question_label_counts")
    result.pop("question_label_policy")
    result["questions"] = {}
    for key, q in current["questions"].items():
        old = dict(q)
        old["label"] = old.pop("scb_label")
        for field in ("kolada_id", "kolada_title", "label_source"):
            old.pop(field, None)
        result["questions"][key] = old
    return result


def digest(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(chunk)
    return h.hexdigest()


def compare_baseline(baseline, site, catalog, derived):
    """Compare every site-data file in the old GitHub Pages ZIP against the rebuilt tree."""
    expected = {p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file()}
    observed = set()
    counts = Counter()
    with zipfile.ZipFile(baseline) as z, z.open("artifact.tar") as stream, \
            tarfile.open(fileobj=stream, mode="r|") as archive:
        for member in archive:
            name = member.name.removeprefix("./")
            if not (member.isfile() and name.startswith("site-data/")):
                continue
            relative = name.removeprefix("site-data/")
            require(relative not in observed, f"Duplicate baseline file {relative}")
            observed.add(relative)
            require(relative in expected, f"Missing current file {relative}")
            with archive.extractfile(member) as f:
                if relative == "catalog.json":
                    require(json.load(f) == canonical_catalog(catalog), "Catalog changed beyond labels")
                elif relative in DERIVED:
                    old, count = canonical_derived(json.load(f), catalog["questions"], before=True)
                    require(old == derived[relative][0], f"{relative}: non-label data changed")
                    require(count == derived[relative][1], f"{relative}: label coverage changed")
                else:
                    with (site / relative).open("rb") as current:
                        require(digest(f) == digest(current), f"Data file changed: {relative}")
                    counts["identical_data_files"] += 1
                    kind = relative.split("/")[0]
                    if kind.startswith("TAB"):
                        counts["question_cubes"] += 1
                    elif kind == "regions":
                        counts["regional_bundles"] += 1
                    elif kind == "summary":
                        counts["annual_summaries"] += 1
    require(expected == observed, f"File sets differ: {expected ^ observed}")
    counts["compared_files"] = len(observed)
    return dict(counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-data", type=Path, default=Path("site-data"))
    parser.add_argument("--raw-data", type=Path)
    parser.add_argument("--baseline-pages-zip", type=Path)
    parser.add_argument("--output", type=Path, default=Path("audit/kolada-site-label-audit.json"))
    args = parser.parse_args()
    catalog = read(args.site_data / "catalog.json")
    mapping = load_crosswalk()["questions"]
    raw = raw_labels(args.raw_data) if args.raw_data is not None else None
    counts = verify_catalog(catalog, mapping, raw)
    derived = {name: canonical_derived(read(args.site_data / name), catalog["questions"])
               for name in sorted(DERIVED)}
    require(all(count > 0 for _, count in derived.values()), "Missing derived question labels")
    report = {"question_labels": counts, "raw_labels_checked": raw is not None,
              "derived_references": {name: n for name, (_, n) in derived.items()}}
    if args.baseline_pages_zip:
        report["baseline_comparison"] = compare_baseline(
            args.baseline_pages_zip, args.site_data, catalog, derived)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Kolada site label audit PASS:", json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
