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
    counts=collections.Counter()
    local=collections.defaultdict(collections.Counter)
    examples=[]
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
        low=[k for k,v in labels.items() if " ".join(v.lower().split()).startswith("andel låga betyg") and "osäkerhetstal" not in v.lower()]
        assert len(high)<=1 and len(low)<=1
        values={}
        for i,coords in enumerate(itertools.product(*axes)):
            c=dict(zip(dims,coords))
            v=raw(ds,i)
            if v is not None: values[(c["Region"],c["MedBakgrund"],c["ContentsCode"])]=v
        def get(r,b,ks): return values.get((r,b,ks[0])) if ks else None
        pairs=[(get(r,b,high),get(r,b,low)) for r in axis(ds,"Region") for b in axis(ds,"MedBakgrund")]
        pairs=[(a,b) for a,b in pairs if a is not None and b is not None]
        valid=len(pairs)>=10 and all(0<=a<=100 and 0<=b<=100 and abs(a+b-100)<=.21 for a,b in pairs)
        for r in axis(ds,"Region"):
            row=web["regions"].get(r,{})
            for bi,b in enumerate(web["backgrounds"]):
                a,z=get(r,b,high),get(r,b,low)
                expected=a if a is not None and 0<=a<=100 else round(100-z,10) if valid and z is not None and 0<=z<=100 else None
                actual=row.get("result",[None]*len(web["backgrounds"]))[bi]
                source=row.get("provenance",[None]*len(web["backgrounds"]))[bi]
                assert actual==expected,(key,e["year"],r,b,actual,expected)
                assert source==("SCB" if expected is not None and a==expected else "complement" if expected is not None else None),(key,r,b,source)
                if catalog.get("uncertainty_available"):
                    base=high if source=="SCB" else low if source=="complement" else []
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
        if not valid: examples.append({"question":catalog["questions"][key]["label"],"year":e["year"],"pairs":len(pairs)})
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
    for k,s in audit.items(): assert s["verified_years"]<=len(catalog["questions"][k]["files"])
    report={"all_regions":dict(counts),"lulea_by_year":dict(local),"unverified_complements":examples,"uncertainty":dict(uncertainty),"lulea_uncertainty_by_year_background":dict(local_uncertainty)}
    Path("audit").mkdir(exist_ok=True)
    Path("audit/statistics.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=="__main__": main()
