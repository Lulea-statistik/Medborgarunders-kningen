import argparse, json, math, itertools, urllib.parse, urllib.request, urllib.error, time
from pathlib import Path
from inventory import get, V2, main as inventory

def codes(d):
    idx=d["category"]["index"]
    return sorted(idx,key=idx.get) if isinstance(idx,dict) else idx

def at(obj,i):
    return obj[i] if isinstance(obj,list) and i<len(obj) else obj.get(str(i)) if isinstance(obj,dict) else None

def post_data(tid, sel):
    url=V2+"/tables/"+tid+"/data?lang=sv&outputFormat=json-stat2"
    body=json.dumps({"selection":[{"variableCode":d,"valueCodes":v} for d,v in sel.items()]}).encode()
    for attempt in range(5):
        try:
            time.sleep(.5)
            req=urllib.request.Request(url,data=body,headers={"Content-Type":"application/json","Accept":"application/json"},method="POST")
            with urllib.request.urlopen(req,timeout=120) as response:
                return json.load(response)
        except urllib.error.HTTPError as e:
            detail=e.read().decode(errors="replace")
            print("SCB error",tid,e.code,detail[:2000],flush=True)
            if e.code not in (429,500,502,503,504) or attempt==4: raise
            time.sleep(max(2**attempt,10 if e.code==429 else 0))
        except (TimeoutError,urllib.error.URLError):
            if attempt==4: raise
            time.sleep(2**attempt)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--full",action="store_true")
    args=parser.parse_args()
    root=Path("data")
    old={ (e["table"],e["year"],e["question"]):e for e in json.loads((root/"manifest.json").read_text()) } if (root/"manifest.json").exists() and not args.full else {}
    inventory()
    records=json.loads(Path("data/inventory.json").read_text())
    # A partial new survey year must not replace the validated archive.
    old_latest=max((k[1] for k in old),default="")
    previous_tables={t for t,y,q in old if y==old_latest}
    years_by_table={}
    for record in records:
        meta=record["metadata_v2"]
        time_axis=meta.get("role",{}).get("time",["Tid"])[0]
        years_by_table[record["v2_id"]]=set(codes(meta["dimension"][time_axis]))
    if previous_tables:
        assert previous_tables<=set(years_by_table),"Previously published tables absent; review inventory"
        newest=max(y for ys in years_by_table.values() for y in ys if y.isdigit())
        assert newest>=old_latest,"Survey year regressed; review metadata"
        if newest>old_latest:
            assert all(newest in years_by_table[t] for t in previous_tables),"Partial new survey year; retry or review retired tables"
    manifest=[]
    for r in records:
        tid=r["v2_id"]; m=r["metadata_v2"]; dims=m["id"]
        vals={d:codes(m["dimension"][d]) for d in dims}
        time=m.get("role",{}).get("time",["Tid"])[0]
        question=next(d for d in dims if d not in ("Region","MedBakgrund","ContentsCode",time))
        folder=Path("data")/tid; folder.mkdir(exist_ok=True)
        (folder/"metadata.json").write_text(json.dumps(m,ensure_ascii=False),encoding="utf-8")
        for year in vals[time]:
            if not year.isdigit() or int(year)<2021: continue
            for q in vals[question]:
                key=(tid,year,q)
                previous=old.get(key)
                if previous and (root/previous["path"]).is_file():
                    manifest.append(previous)
                    continue
                sel={**vals,time:[year],question:[q]}
                n=math.prod(map(len,sel.values()))
                if n>150000: raise ValueError(f"{tid}: för stort uttag {n}")
                print('Request',tid,year,q,n,flush=True)
                ds=post_data(tid,sel)
                assert set(ds["id"])==set(dims),tid
                assert math.prod(ds["size"])==n,tid
                for d in dims: assert set(codes(ds["dimension"][d]))==set(sel[d]),(tid,d)
                values=ds["value"]
                if isinstance(values,list): assert len(values)==n
                nonnull=sum(at(values,i) is not None for i in range(n))
                filename=f"{year}-{urllib.parse.quote(q,safe='')}.json"
                (folder/filename).write_text(json.dumps(ds,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
                manifest.append({"table":tid,"year":year,"question":q,"path":f"{tid}/{filename}","cells":n,"nonmissing":nonnull})
                print(tid,year,q,n,nonnull,flush=True)
    Path("data/manifest.json").write_text(json.dumps(manifest,ensure_ascii=False),encoding="utf-8")
    print("Reused:",sum(e==old.get((e['table'],e['year'],e['question'])) for e in manifest))
    print("Uttag:",len(manifest),"Celler:",sum(x["cells"] for x in manifest),"Publicerade:",sum(x["nonmissing"] for x in manifest))
if __name__=="__main__": main()
