import json, math, itertools, urllib.parse
from pathlib import Path
from inventory import get, V2, main as inventory

def codes(d):
    idx=d["category"]["index"]
    return sorted(idx,key=idx.get) if isinstance(idx,dict) else idx

def at(obj,i):
    return obj[i] if isinstance(obj,list) and i<len(obj) else obj.get(str(i)) if isinstance(obj,dict) else None

def main():
    inventory()
    records=json.loads(Path("data/inventory.json").read_text())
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
                sel={**vals,time:[year],question:[q]}
                n=math.prod(map(len,sel.values()))
                if n>150000: raise ValueError(f"{tid}: för stort uttag {n}")
                params={"lang":"sv","outputFormat":"json-stat2",**{f"valueCodes[{d}]":",".join(v) for d,v in sel.items()}}
                ds=get(V2+"/tables/"+tid+"/data?"+urllib.parse.urlencode(params))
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
    print("Uttag:",len(manifest),"Celler:",sum(x["cells"] for x in manifest),"Publicerade:",sum(x["nonmissing"] for x in manifest))
if __name__=="__main__": main()
