"""Apply the reviewed SCB -> Kolada crosswalk to display labels only."""
import json
import re
from collections import Counter
from pathlib import Path

MAPPING = Path(__file__).resolve().parents[1] / "config" / "kolada-question-labels.json"
TITLE = re.compile(r"Medborgarundersökningen\s*-\s*(.+?),\s*andel\s*\(%\)\s*")


def normalize(text):
    return " ".join(text.split())


def display_label(title):
    # The survey name and unit already appear in the interface.
    match = TITLE.fullmatch(title)
    if not match:
        raise ValueError(f"Unexpected Kolada title: {title}")
    return match.group(1).strip()


def load_crosswalk(path=MAPPING):
    doc = json.loads(path.read_text(encoding="utf-8"))
    if doc["schema_version"] != 1:
        raise ValueError("Unsupported crosswalk schema")
    ids = set()
    for key, entry in doc["questions"].items():
        if not entry["scb_label"]:
            raise ValueError(f"Missing original SCB label for {key}")
        status = entry["status"]
        if status == "unmatched":
            if "kolada_id" in entry:
                raise ValueError(f"Unmatched question has Kolada ID: {key}")
            continue
        if status != "verified":
            raise ValueError(f"Unexpected review status: {key}")
        kid = entry["kolada_id"]
        evidence = entry["comparison"]
        if not re.fullmatch(r"N\d{5}", kid) or kid in ids:
            raise ValueError(f"Invalid or duplicate Kolada ID: {key}")
        if (evidence["max_abs_pe"] != 0 or evidence["pairs"] < 12
                or evidence["regions"] < 4 or len(set(evidence["years"])) < 2):
            raise ValueError(f"Insufficient numerical evidence: {key}")
        display_label(entry["kolada_title"])
        ids.add(kid)
    return doc


def apply_question_labels(catalog, crosswalk=None, labels_by_key=None):
    """Preserve the SCB label and key. Fail closed on new/changed questions."""
    if crosswalk is None:
        crosswalk = load_crosswalk()
    mapping = crosswalk["questions"]
    counts = Counter({"Kolada": 0, "SCB": 0})
    for key, question in catalog["questions"].items():
        original = question.get("scb_label", question["label"])
        question["scb_label"] = original
        question["label"] = original
        question["label_source"] = "SCB"
        question.pop("kolada_id", None)
        question.pop("kolada_title", None)
        entry = mapping.get(key)
        originals = {normalize(original)}
        if labels_by_key:
            originals.update(normalize(label) for label in labels_by_key.get(key, ()))
        if entry and entry["status"] == "verified":
            if originals == {normalize(entry["scb_label"])}:
                question.update(label=display_label(entry["kolada_title"]),
                                label_source="Kolada",
                                kolada_id=entry["kolada_id"],
                                kolada_title=entry["kolada_title"])
            else:
                print(f"SCB-frågetext ändrad för {key}; behåller SCB-namn för ny granskning.")
        elif entry is None:
            print(f"Ny SCB-fråga {key}; behåller SCB-namn för ny granskning.")
        counts[question["label_source"]] += 1
    catalog["question_label_policy"] = "verified_kolada_v1"
    catalog["question_label_counts"] = dict(counts)
    print("Frågebenämningar:", dict(counts))
    return counts
