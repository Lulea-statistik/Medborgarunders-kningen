import json, itertools, math, collections, statistics
from pathlib import Path
def read(p): return json.loads(Path(p).read_text(encoding="utf-8"))
def axis(ds,d):
    ix=ds["dimension"][d]["category"]["index"]
    return sorted(ix,key=ix.get) if isinstance(ix,dict) else ix
def raw(ds,i):
    v=ds["value"]
    return v[i] if isinstance(v,list) else v.get(str(i))
def main():
    catalog=read("site-data/catalog.json")
    audit=read("site-data/result-audit.json")
    assert catalog.get("result_policy")=="direct_scb_only_v1"
    counts=collections.Counter()
    local=collections.defaultdict(collections.Counter)
    raw_cells=0
    raw_statuses=0
    uncertainty=collections.Counter()
    local_uncertainty=collections.defaultdict(collections.Counter)
    for e in read("data/manifest.json"):
        key=e["table"]+":"+e["question"]
        assert catalog["questions"][key]["files"][e["year"]]==e["path"]
        ds=read(Path("data")/e["path"])
        web=read(Path("site-data")/e["path"])
        dims=ds["id"]
        axes=[axis(ds,d) for d in dims]
        labels=ds["dimension"]["ContentsCode"]["category"]["label"]
        high=[k for k,v in labels.items() if " ".join(v.lower().split()).startswith("andel höga betyg") and "osäkerhetstal" not in v.lower()]
        assert len(high)<=1
        values={}; statuses={}
        st=ds.get("status",{})
        for i,coords in enumerate(itertools.product(*axes)):
            c=dict(zip(dims,coords))
            k=(c["Region"],c["MedBakgrund"],c["ContentsCode"])
            values[k]=raw(ds,i)
            statuses[k]=st[i] if isinstance(st,list) and i<len(st) else st.get(str(i)) if isinstance(st,dict) else None
        def get(r,b,ks): return values.get((r,b,ks[0])) if ks else None
        assert web["backgrounds"]==axis(ds,"MedBakgrund") and web["measures"]==axis(ds,"ContentsCode")
        for r in axis(ds,"Region"):
            row=web["regions"].get(r,{})
            for bi,b in enumerate(web["backgrounds"]):
                for mi,m in enumerate(web["measures"]):
                    j=bi*len(web["measures"])+mi
                    raw_value=values[(r,b,m)]
                    raw_status=statuses[(r,b,m)]
                    assert (row["v"][j] if row else None)==raw_value,(key,e["year"],r,b,m)
                    assert (row["s"][j] if row else None)==raw_status,(key,e["year"],r,b,m,"status")
                    raw_cells+=1
                    raw_statuses+=int(raw_status is not None)
                a=get(r,b,high)
                expected=a if a is not None and 0<=a<=100 else None
                actual=row.get("result",[None]*len(web["backgrounds"]))[bi]
                source=row.get("provenance",[None]*len(web["backgrounds"]))[bi]
                assert actual==expected,(key,e["year"],r,b,actual,expected)
                assert source==("SCB" if expected is not None else None),(key,r,b,source)
                if catalog.get("uncertainty_available"):
                    base=high if source=="SCB" else []
                    measure=None
                    if base:
                        target=" ".join(labels[base[0]].lower().split())+" - osäkerhetstal"
                        matches=[k for k,l in labels.items() if " ".join(l.lower().split())==target]
                        assert len(matches)==1,(key,e["year"],target)
                        measure=matches[0]
                    margin=get(r,b,[measure]) if measure else None
                    assert row.get("uncertainty",[None]*len(web["backgrounds"]))[bi]==margin,(key,e["year"],r,b,margin)
                    assert row.get("uncertainty_measure",[None]*len(web["backgrounds"]))[bi]==(measure if margin is not None else None)
                    category=(source+" with margin" if margin is not None else source+" without margin") if source else "no result"
                    uncertainty[category]+=1
                    if r=="2580": local_uncertainty[e["year"]+":"+b][category]+=1
                counts[source or "missing"]+=1
                if r=="2580": local[e["year"]][source or "missing"]+=1
    # Summary is also a publication surface; check it against direct-only cube results.
    for year in catalog["years"]:
        summary=read(Path("site-data/summary")/(year+".json"))
        expected_keys={k for k,q in catalog["questions"].items() if year in q["files"]}
        assert set(summary)==expected_keys,year
        for key in expected_keys:
            cube=read(Path("site-data")/catalog["questions"][key]["files"][year])
            i=cube["backgrounds"].index("000")
            from population import municipal
            vals={r:row["result"][i] for r,row in cube["regions"].items()
                  if municipal(r) and row["result"][i] is not None}
            x=summary[key]
            assert x["values"]==vals and x["n"]==len(vals),(key,year)
            assert x["median"]==(statistics.median(vals.values()) if vals else None),(key,year)
            assert x["uncertainty"]=={r:cube["regions"][r]["uncertainty"][i] for r in vals},(key,year)
    # Verify bundles preserve every original regional row, including raw measures.
    if catalog.get("region_bundles"):
        for year in catalog["years"]:
            bundles={r:read(Path("site-data/regions")/r/(year+".json")) for r in catalog["regions"]}
            for q in catalog["questions"].values():
                path=q["files"].get(year)
                if not path: continue
                cube=read(Path("site-data")/path)
                for r,bundle in bundles.items():
                    expected={"backgrounds":cube["backgrounds"],"measures":cube["measures"],"regions":{r:cube["regions"][r]}} if r in cube["regions"] else None
                    assert bundle.get(path)==expected,(r,year,path)
        print("Region bundles: all rows verified")
    assert counts.get("complement",0)==0
    assert all(v.get("derived",0)==0 for v in audit.values())
    report={"all_regions":dict(counts),"lulea_by_year":dict(local),"result_policy":"direct_scb_only_v1","raw_cells_checked":raw_cells,"raw_statuses_checked":raw_statuses,"uncertainty":dict(uncertainty),"lulea_uncertainty_by_year_background":dict(local_uncertainty)}
    Path("audit").mkdir(exist_ok=True)
    Path("audit/statistics.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=="__main__": main()
