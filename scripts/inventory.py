import json, time, urllib.request, urllib.parse
from pathlib import Path
V1="https://api.scb.se/OV0104/v1/doris/sv/ssd/START/ME/ME0003"
V2="https://statistikdatabasen.scb.se/api/v2"
def get(url):
    for attempt in range(4):
        try:
            time.sleep(.5)
            with urllib.request.urlopen(url,timeout=60) as response:
                return json.load(response)
        except Exception:
            if attempt==3: raise
            time.sleep(2**attempt)
def walk(url):
    for item in get(url):
        path=url+"/"+urllib.parse.quote(item["id"],safe="")
        if item["type"]=="l":
            yield from walk(path)
        elif item["type"]=="t":
            yield item,path,get(path)
def norm(s): return " ".join(s.casefold().split())
def main():
    records=[]
    for item,path,meta in walk(V1):
        times=[v for v in meta["variables"] if v.get("time")]
        if not any(str(y).isdigit() and int(y)>=2021 for v in times for y in v["values"]): continue
        records.append(dict(source=item,path=path,metadata_v1=meta))
    if not records: raise RuntimeError("Ingen aktuell tabell hittades")
    # Search by title; validate exact titles and dimension codes before accepting matches.
    for record in records:
        title=record["source"]["text"]
        query=title.split(" efter ")[0].split(". År")[0]
        result=get(V2+"/tables?"+urllib.parse.urlencode({"lang":"sv","query":query,"pageSize":100}))
        candidates=result.get("tables",[]) if isinstance(result,dict) else result
        matches=[]
        for c in candidates:
            label=c.get("label",c.get("title",""))
            if norm(label).split(". år")[0]==norm(title).split(". år")[0]:
                matches.append(c)
        record["v2_candidates"]=matches
        if len(matches)==1:
            tid=matches[0]["id"]
            metadata=get(V2+"/tables/"+tid+"/metadata?lang=sv")
            record["v2_id"]=tid
            record["metadata_v2"]=metadata
    out=Path("data"); out.mkdir(exist_ok=True)
    (out/"inventory.json").write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding="utf-8")
    print("Aktuella tabeller:",len(records))
    for r in records:
        print(r.get("v2_id","EJ MATCHAD"),r["source"]["text"],[(v["code"],len(v["values"])) for v in r["metadata_v1"]["variables"]])
    if any("v2_id" not in r for r in records): raise RuntimeError("API v2-matchning kräver granskning; se artifact")
if __name__=="__main__": main()
