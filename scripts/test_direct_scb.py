"""Synthetic release regression test: no source data or network requests."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import build_site
import statistics_audit
import population
from datetime import date

def write(path, obj):
    p=Path(path)
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(obj),encoding="utf-8")

def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))

def main():
    old=Path.cwd()
    with TemporaryDirectory() as tmp:
        try:
            os.chdir(tmp)
            y=str(date.today().year)
            path=f"TAB4470/{y}-010.json"
            axes={"Region":["2580","2582","2584"],"MedBakgrund":["000"],
                  "ContentsCode":["hi","hu","lo","lu"],"Tid":[y],"Question":["010"]}
            labels={"hi":"andel höga betyg","hu":"andel höga betyg - Osäkerhetstal",
                    "lo":"andel låga betyg","lu":"andel låga betyg - Osäkerhetstal"}
            ds={"id":list(axes),"size":[len(v) for v in axes.values()],
                "dimension":{d:{"category":{"index":v,"label":{k:labels.get(k,k) for k in v}}}
                             for d,v in axes.items()},
                "value":[None,None,25,3,70,4,30,4,None,None,None,None],
                "status":{"0":"..","1":"..","8":"..","9":"..","10":"..","11":".."}}
            write("data/"+path,ds)
            write("data/manifest.json",[{"table":"TAB4470","year":y,"question":"010","path":path}])
            write("data/inventory.json",[{"v2_id":"TAB4470","source":{"text":"Medborgarnas syn på skola och omsorg efter region och bakgrund"}}])
            with patch.dict(os.environ,{"OFFLINE_DATA":"1"}):
                build_site.main()
            cube=read("site-data/"+path)
            rows=cube["regions"]
            assert rows["2580"]["result"]==[None]
            assert rows["2580"]["uncertainty"]==[None]
            assert rows["2580"]["s"][:2]==["..",".."]
            assert rows["2584"]["v"]==[None]*4 and rows["2584"]["s"]==[".."]*4
            assert rows["2582"]["result"]==[70] and rows["2582"]["uncertainty"]==[4]
            assert read(f"site-data/summary/{y}.json")["TAB4470:010"]["values"]=={"2582":70}
            assert read("site-data/population.json")["pending_years"]==[y]
            assert read("site-data/population.json")["years"]=={}
            statistics_audit.main()
            print("Synthetic direct-SCB and missing-population checks passed")
        finally:
            os.chdir(old)

if __name__=="__main__":
    main()
