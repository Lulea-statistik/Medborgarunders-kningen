import copy
import unittest

from kolada_question_labels import apply_question_labels, display_label, load_crosswalk


class QuestionLabelTests(unittest.TestCase):
    def setUp(self):
        self.crosswalk = load_crosswalk()
        self.mapping = self.crosswalk["questions"]

    def test_reviewed_snapshot(self):
        verified = [v for v in self.mapping.values() if v["status"] == "verified"]
        self.assertEqual(len(self.mapping), 112)
        self.assertEqual(len(verified), 111)
        self.assertEqual(sum(v["comparison"]["pairs"] for v in verified), 10140)
        self.assertEqual(self.mapping["TAB5871:1170"]["status"], "unmatched")
        self.assertEqual(len({v["kolada_id"] for v in verified}), 111)

    def test_catalog_changes_only_labels_and_metadata(self):
        original = {"questions": {
            k: {"table": k.split(":")[0], "label": v["scb_label"], "files": {"2026": "cube.json"}}
            for k, v in self.mapping.items()
        }, "years": ["2026"], "measures": {"result": "Andel"}, "regions": {"2580": "Luleå"}}
        catalog = copy.deepcopy(original)
        self.assertEqual(apply_question_labels(catalog), {"Kolada": 111, "SCB": 1})
        for k, q in catalog["questions"].items():
            entry = self.mapping[k]
            self.assertEqual(q["scb_label"], original["questions"][k]["label"])
            if entry["status"] == "verified":
                self.assertEqual(q["label"], display_label(entry["kolada_title"]))
                self.assertEqual(q["kolada_title"], entry["kolada_title"])
                self.assertEqual(q["kolada_id"], entry["kolada_id"])
            else:
                self.assertEqual(q["label"], q["scb_label"])
                self.assertNotIn("kolada_id", q)
            self.assertEqual("korruption" in q["label"].lower(), "korruption" in q["scb_label"].lower())
        updated = copy.deepcopy(catalog)
        apply_question_labels(updated)
        self.assertEqual(updated, catalog)
        for q in catalog["questions"].values():
            q["label"] = q.pop("scb_label")
            for f in ("label_source", "kolada_id", "kolada_title"):
                q.pop(f, None)
        for f in ("question_label_policy", "question_label_counts"):
            catalog.pop(f)
        self.assertEqual(catalog, original)

    def test_new_and_changed_questions_keep_original(self):
        catalog = {"questions": {
            "TAB4470:010": {"label": "ny fråga om förskolan"},
            "TAB4470:020": {"label": self.mapping["TAB4470:020"]["scb_label"]},
            "new:key": {"label": "Ny fråga"}
        }}
        apply_question_labels(catalog, labels_by_key={"TAB4470:020": ["ändrad formulering"]})
        for q in catalog["questions"].values():
            self.assertEqual(q["label_source"], "SCB")
            self.assertEqual(q["label"], q["scb_label"])
            self.assertNotIn("kolada_id", q)

    def test_display_title(self):
        self.assertEqual(display_label("Medborgarundersökningen - Förskolan fungerar bra i kommunen, andel (%)"),
                         "Förskolan fungerar bra i kommunen")
        self.assertEqual(display_label("Medborgarundersökningen - Test, andel(%)"), "Test")
        with self.assertRaises(ValueError):
            display_label("Okänt format")


if __name__ == "__main__":
    unittest.main()
