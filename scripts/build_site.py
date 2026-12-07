import json, math, collections, shutil, re
from pathlib import Path
from download import codes, at

def load(p): return json.loads(p.read_text(encoding="utf-8"))
def write(p,x):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(x,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
def main():
    root=Path("data"); out=Path("site-data")
    if out.exists(): shutil.rmtree(out)
    manifest=load(root/"manifest.json"); inventory=load(root/"inventory.json")
    source_titles={r['v2_id']:r['source']['text'] for r in inventory}
    def short_title(title):
        label=re.sub(r'^Medborgarnas (?:övergripande )?syn på\s+', '', title, flags=re.I)
        label=re.split(r'\s+efter region och bakgrund\b', label, maxsplit=1, flags=re.I)[0].strip()
        label=label.replace("internettuppkoppling", "internetuppkoppling").replace("sammhällsstörningar", "samhällsstörningar")
        return label[:1].upper()+label[1:]
    tables={k:short_title(v) for k,v in source_titles.items()}
    assert all(tables.values()) and len(set(tables.values()))==len(tables)
    assert tables['TAB4470']=='Skola och omsorg'
    catalog={"tables":tables,"table_source_titles":source_titles,"questions":{},"regions":{},"backgrounds":{},"measures":{},"years":sorted(set(e["year"] for e in manifest))}
    summary=collections.defaultdict(list)
    audit=collections.defaultdict(collections.Counter)
    for e in manifest:
        ds=load(root/e["path"]); dims=ds["id"]; sizes=ds["size"]
        axes={d:codes(ds["dimension"][d]) for d in dims}
        q=next(d for d in dims if d not in ("Region","MedBakgrund","ContentsCode","Tid"))
        for d,k in (("Region","regions"),("MedBakgrund","backgrounds"),("ContentsCode","measures")):
            catalog[k].update(ds["dimension"][d]["category"]["label"])
        key=e["table"]+":"+e["question"]
        catalog["questions"].setdefault(key,{"table":e["table"],"label":ds["dimension"][q]["category"]["label"][e["question"]]})
        # Canonical region x background x measure layout; preserve original null and status.
        strides={d:math.prod(sizes[i+1:]) for i,d in enumerate(dims)}
        values=ds["value"]; status=ds.get("status",{})
        rows={}
        for ri,r in enumerate(axes["Region"]):
            vals=[]; sts=[]
            for bi,b in enumerate(axes["MedBakgrund"]):
                for mi,m in enumerate(axes["ContentsCode"]):
                    i=ri*strides["Region"]+bi*strides["MedBakgrund"]+mi*strides["ContentsCode"]
                    vals.append(at(values,i)); sts.append(at(status,i))
            if any(v is not None for v in vals):
                rows[r]={"v":vals,"s":sts}
        # Only infer complements after checking paired published values for this question/year.
        labels=ds["dimension"]["ContentsCode"]["category"]["label"]
        def norm(t): return " ".join(t.casefold().split())
        hi=next((i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m]).startswith("andel höga betyg") and "osäkerhetstal" not in norm(labels[m])),None)
        lo=next((i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m]).startswith("andel låga betyg") and "osäkerhetstal" not in norm(labels[m])),None)
        def margin_index(index):
            if index is None: return None
            target=norm(labels[axes["ContentsCode"][index]])+" - osäkerhetstal"
            matches=[i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m])==target]
            assert len(matches)==1,(key,e["year"],target,matches)
            return matches[0]
        hu,lu=margin_index(hi),margin_index(lo)
        width=len(axes["ContentsCode"])
        pairs=[]
        if hi is not None and lo is not None:
            for row in rows.values():
                for j in range(0,len(row["v"]),width):
                    a,b=row["v"][j+hi],row["v"][j+lo]
                    if isinstance(a,(int,float)) and isinstance(b,(int,float)): pairs.append((a,b))
        verified=len(pairs)>=10 and all(0<=a<=100 and 0<=b<=100 and abs(a+b-100)<=0.21 for a,b in pairs)
        stats=audit[key]
        stats["paired"]+=len(pairs)
        stats["verified_years"]+=int(verified)
        for row in rows.values():
            result=[]; provenance=[]
            for j in range(0,len(row["v"]),width):
                a=row["v"][j+hi] if hi is not None else None
                b=row["v"][j+lo] if lo is not None else None
                if isinstance(a,(int,float)) and 0<=a<=100: result.append(a); provenance.append("SCB"); stats["direct"]+=1
                elif verified and isinstance(b,(int,float)) and 0<=b<=100: result.append(round(100-b,10)); provenance.append("complement"); stats["derived"]+=1
                else: result.append(None); provenance.append(None); stats["missing"]+=1
            margins=[]; margin_sources=[]
            for bi,source in enumerate(provenance):
                mi=hu if source=="SCB" else lu if source=="complement" else None
                u=row["v"][bi*width+mi] if mi is not None else None
                assert u is None or (isinstance(u,(int,float)) and math.isfinite(u) and 0<=u<=100),(key,e["year"],u)
                margins.append(u)
                margin_sources.append(axes["ContentsCode"][mi] if u is not None else None)
            row["result"]=result; row["provenance"]=provenance
            row["uncertainty"]=margins; row["uncertainty_measure"]=margin_sources
        path=Path(e["path"])
        write(out/path,{"backgrounds":axes["MedBakgrund"],"measures":axes["ContentsCode"],"regions":rows})
        catalog["questions"][key].setdefault("files",{})[e["year"]]=e["path"]
    # One bundle per region and year, preserving all original measures and provenance.
    for year in catalog["years"]:
        bundles={r:{} for r in catalog["regions"]}
        for q in catalog["questions"].values():
            path=q["files"].get(year)
            if not path: continue
            cube=load(out/path)
            for r,row in cube["regions"].items():
                bundles[r][path]={"backgrounds":cube["backgrounds"],"measures":cube["measures"],"regions":{r:row}}
        for r,bundle in bundles.items():
            write(out/"regions"/r/(year+".json"),bundle)
    # Compact cross-sectional summary: total population, one row per question/year.
    import statistics
    import re
    for year in catalog["years"]:
        summary={}
        for key,q in catalog["questions"].items():
            path=q["files"].get(year)
            if not path: continue
            cube=load(out/path)
            i=cube["backgrounds"].index("000")
            vals={r:o["result"][i] for r,o in cube["regions"].items()
                  if re.fullmatch(r"(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}",r)
                  and not r.endswith("00") and o["result"][i] is not None}
            median=statistics.median(vals.values()) if vals else None
            summary[key]={"median":median,"n":len(vals),"values":vals,"uncertainty":{r:cube["regions"][r]["uncertainty"][i] for r in vals}}
        write(out/"summary"/(year+".json"),summary)
    from population import fetch_population
    fetch_population(catalog,out)
    catalog["uncertainty_available"]=True
    catalog["population_available"]=True
    catalog["summary_available"]=True
    catalog["region_bundles"]=True
    write(out/"catalog.json",catalog)
    write(out/"result-audit.json",audit)
    print("Gemensamt resultat:",dict(sum((collections.Counter(x) for x in audit.values()),collections.Counter())))
    print("Webbfiler:",len(manifest),"Frågor:",len(catalog["questions"]))
if __name__=="__main__": main()
, '', label, flags=re.I).strip()
        return label[:1].upper()+label[1:]
    tables={k:short_title(v) for k,v in source_titles.items()}
    assert all(tables.values()) and len(set(tables.values()))==len(tables)
    assert tables['TAB4470']=='Skola och omsorg'
    catalog={"tables":tables,"questions":{},"regions":{},"backgrounds":{},"measures":{},"years":sorted(set(e["year"] for e in manifest))}
    summary=collections.defaultdict(list)
    audit=collections.defaultdict(collections.Counter)
    for e in manifest:
        ds=load(root/e["path"]); dims=ds["id"]; sizes=ds["size"]
        axes={d:codes(ds["dimension"][d]) for d in dims}
        q=next(d for d in dims if d not in ("Region","MedBakgrund","ContentsCode","Tid"))
        for d,k in (("Region","regions"),("MedBakgrund","backgrounds"),("ContentsCode","measures")):
            catalog[k].update(ds["dimension"][d]["category"]["label"])
        key=e["table"]+":"+e["question"]
        catalog["questions"].setdefault(key,{"table":e["table"],"label":ds["dimension"][q]["category"]["label"][e["question"]]})
        # Canonical region x background x measure layout; preserve original null and status.
        strides={d:math.prod(sizes[i+1:]) for i,d in enumerate(dims)}
        values=ds["value"]; status=ds.get("status",{})
        rows={}
        for ri,r in enumerate(axes["Region"]):
            vals=[]; sts=[]
            for bi,b in enumerate(axes["MedBakgrund"]):
                for mi,m in enumerate(axes["ContentsCode"]):
                    i=ri*strides["Region"]+bi*strides["MedBakgrund"]+mi*strides["ContentsCode"]
                    vals.append(at(values,i)); sts.append(at(status,i))
            if any(v is not None for v in vals):
                rows[r]={"v":vals,"s":sts}
        # Only infer complements after checking paired published values for this question/year.
        labels=ds["dimension"]["ContentsCode"]["category"]["label"]
        def norm(t): return " ".join(t.casefold().split())
        hi=next((i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m]).startswith("andel höga betyg") and "osäkerhetstal" not in norm(labels[m])),None)
        lo=next((i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m]).startswith("andel låga betyg") and "osäkerhetstal" not in norm(labels[m])),None)
        def margin_index(index):
            if index is None: return None
            target=norm(labels[axes["ContentsCode"][index]])+" - osäkerhetstal"
            matches=[i for i,m in enumerate(axes["ContentsCode"]) if norm(labels[m])==target]
            assert len(matches)==1,(key,e["year"],target,matches)
            return matches[0]
        hu,lu=margin_index(hi),margin_index(lo)
        width=len(axes["ContentsCode"])
        pairs=[]
        if hi is not None and lo is not None:
            for row in rows.values():
                for j in range(0,len(row["v"]),width):
                    a,b=row["v"][j+hi],row["v"][j+lo]
                    if isinstance(a,(int,float)) and isinstance(b,(int,float)): pairs.append((a,b))
        verified=len(pairs)>=10 and all(0<=a<=100 and 0<=b<=100 and abs(a+b-100)<=0.21 for a,b in pairs)
        stats=audit[key]
        stats["paired"]+=len(pairs)
        stats["verified_years"]+=int(verified)
        for row in rows.values():
            result=[]; provenance=[]
            for j in range(0,len(row["v"]),width):
                a=row["v"][j+hi] if hi is not None else None
                b=row["v"][j+lo] if lo is not None else None
                if isinstance(a,(int,float)) and 0<=a<=100: result.append(a); provenance.append("SCB"); stats["direct"]+=1
                elif verified and isinstance(b,(int,float)) and 0<=b<=100: result.append(round(100-b,10)); provenance.append("complement"); stats["derived"]+=1
                else: result.append(None); provenance.append(None); stats["missing"]+=1
            margins=[]; margin_sources=[]
            for bi,source in enumerate(provenance):
                mi=hu if source=="SCB" else lu if source=="complement" else None
                u=row["v"][bi*width+mi] if mi is not None else None
                assert u is None or (isinstance(u,(int,float)) and math.isfinite(u) and 0<=u<=100),(key,e["year"],u)
                margins.append(u)
                margin_sources.append(axes["ContentsCode"][mi] if u is not None else None)
            row["result"]=result; row["provenance"]=provenance
            row["uncertainty"]=margins; row["uncertainty_measure"]=margin_sources
        path=Path(e["path"])
        write(out/path,{"backgrounds":axes["MedBakgrund"],"measures":axes["ContentsCode"],"regions":rows})
        catalog["questions"][key].setdefault("files",{})[e["year"]]=e["path"]
    # One bundle per region and year, preserving all original measures and provenance.
    for year in catalog["years"]:
        bundles={r:{} for r in catalog["regions"]}
        for q in catalog["questions"].values():
            path=q["files"].get(year)
            if not path: continue
            cube=load(out/path)
            for r,row in cube["regions"].items():
                bundles[r][path]={"backgrounds":cube["backgrounds"],"measures":cube["measures"],"regions":{r:row}}
        for r,bundle in bundles.items():
            write(out/"regions"/r/(year+".json"),bundle)
    # Compact cross-sectional summary: total population, one row per question/year.
    import statistics
    import re
    for year in catalog["years"]:
        summary={}
        for key,q in catalog["questions"].items():
            path=q["files"].get(year)
            if not path: continue
            cube=load(out/path)
            i=cube["backgrounds"].index("000")
            vals={r:o["result"][i] for r,o in cube["regions"].items()
                  if re.fullmatch(r"(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}",r)
                  and not r.endswith("00") and o["result"][i] is not None}
            median=statistics.median(vals.values()) if vals else None
            summary[key]={"median":median,"n":len(vals),"values":vals,"uncertainty":{r:cube["regions"][r]["uncertainty"][i] for r in vals}}
        write(out/"summary"/(year+".json"),summary)
    from population import fetch_population
    fetch_population(catalog,out)
    catalog["uncertainty_available"]=True
    catalog["population_available"]=True
    catalog["summary_available"]=True
    catalog["region_bundles"]=True
    write(out/"catalog.json",catalog)
    write(out/"result-audit.json",audit)
    print("Gemensamt resultat:",dict(sum((collections.Counter(x) for x in audit.values()),collections.Counter())))
    print("Webbfiler:",len(manifest),"Frågor:",len(catalog["questions"]))
if __name__=="__main__": main()
