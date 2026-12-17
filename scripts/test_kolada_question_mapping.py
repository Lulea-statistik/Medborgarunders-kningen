"""Synthetic cases: no production question names or values."""
import unittest
from audit_kolada_question_mapping import evidence, match, parse_values, strong

class MappingTest(unittest.TestCase):
    def setUp(self):
        self.coords = [(r, y) for r in ("2580", "2582", "0780", "1488") for y in ("2023", "2024", "2025")]
        self.values = {coord: 20 + i * 2.3 for i, coord in enumerate(self.coords)}
        self.kpi = {"N00001": {"title": "Test andel höga betyg (Medborgarundersökningen)", "description": "SCB. Testdefinition."}}
        self.cat = {"tables":{"TAB1":"Testtema"}, "questions":{"TAB1:1":{"table":"TAB1","label":"Testfråga","files":{y: y for y in ("2023","2024","2025")}}}}

    def test_rounding_and_total_gender(self):
        parsed = parse_values([{"kpi":"N00001","municipality":"2580","period":2025,
                                 "values":[{"gender":"K","value":70},{"gender":"T","value":30.2},{"gender":"M","value":20}]}],
                              {"N00001"},{"2580"},{"2025"})
        self.assertEqual(parsed, {"N00001":{("2580","2025"):30.2}})
        rounded = {k:round(v) for k,v in self.values.items()}
        self.assertTrue(strong(evidence(self.values, rounded)))

    def test_unique_candidate_not_approved(self):
        rows = match(self.cat, {"TAB1:1": self.values}, self.kpi, {"N00001":self.values})
        self.assertEqual(rows[0]["status"], "unique_numeric_candidate")
        self.assertEqual(rows[0]["candidate"]["kolada_id"], "N00001")
        self.assertFalse(rows[0]["approved"])

    def test_reject_opposite_and_single_year(self):
        self.assertFalse(strong(evidence(self.values, {k:100-v for k,v in self.values.items()})))
        self.assertFalse(strong(evidence(self.values, {k:v for k,v in self.values.items() if k[1]=="2025"})))
        self.assertFalse(strong(evidence(self.values, {})))

    def test_ambiguous(self):
        self.kpi["N00002"] = dict(self.kpi["N00001"])
        row = match(self.cat, {"TAB1:1":self.values}, self.kpi, {"N00001":self.values,"N00002":self.values})[0]
        self.assertEqual(row["status"],"ambiguous_numeric")
        self.assertIsNone(row["candidate"])

    def test_duplicate_question_collision(self):
        self.cat["questions"]["TAB1:2"] = dict(self.cat["questions"]["TAB1:1"])
        rows = match(self.cat, {"TAB1:1":self.values,"TAB1:2":self.values}, self.kpi, {"N00001":self.values})
        self.assertTrue(all(r["status"]=="collision_review" and r["candidate"] is None for r in rows))

if __name__=="__main__":
    unittest.main()
