import copy
import unittest

from audit_kolada_site_labels import canonical_catalog, canonical_derived, verify_catalog
from kolada_question_labels import apply_question_labels, load_crosswalk


class SiteLabelAuditTests(unittest.TestCase):
    def setUp(self):
        self.mapping = load_crosswalk()
        self.key = "TAB4470:010"
        self.original = self.mapping["questions"][self.key]["scb_label"]
        self.old = {"result_policy": "direct_scb_only_v1", "questions": {
            self.key: {"label": self.original, "files": {"2026": "example.json"}}}}
        self.catalog = copy.deepcopy(self.old)
        apply_question_labels(self.catalog, self.mapping)
        self.new = self.catalog["questions"][self.key]["label"]

    def test_exact_catalog(self):
        self.assertEqual(verify_catalog(self.catalog, self.mapping["questions"],
                                       {self.key: [self.original]}), {"Kolada": 1, "SCB": 0})
        self.assertEqual(canonical_catalog(self.catalog), self.old)
        self.catalog["questions"][self.key]["label"] = "Fel namn"
        with self.assertRaises(ValueError):
            verify_catalog(self.catalog, self.mapping["questions"], {self.key: [self.original]})

    def test_changed_year_falls_back(self):
        c = copy.deepcopy(self.old)
        changed = {self.key: [self.original, "Ny formulering"]}
        apply_question_labels(c, self.mapping, changed)
        self.assertEqual(verify_catalog(c, self.mapping["questions"], changed),
                         {"Kolada": 0, "SCB": 1})
        with self.assertRaises(ValueError):
            verify_catalog(self.catalog, self.mapping["questions"], changed)

    def test_derived_only_question_label(self):
        a = {"question": self.key, "label": self.new, "number": 45,
             "other": {"label": "Grupp", "number": 22}}
        b = copy.deepcopy(a)
        b["label"] = self.original
        self.assertEqual(canonical_derived(a, self.catalog["questions"]),
                         canonical_derived(b, self.catalog["questions"], before=True))
        b["number"] = 46
        self.assertNotEqual(canonical_derived(a, self.catalog["questions"]),
                            canonical_derived(b, self.catalog["questions"], before=True))
        a["label"] = self.original
        with self.assertRaises(ValueError):
            canonical_derived(a, self.catalog["questions"])


if __name__ == "__main__":
    unittest.main()
