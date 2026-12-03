import json, math, collections, shutil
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
    tables={r["v2_id"]:r["source"]["text"] for r in inventory}
    catalog={"tables":tables,"questions":{},"regions":{},"backgrounds":{},"measures":{},"years":sorted(set(e["year"] for e in manifest))}
    summary=collections.defaultdict(list)
    for e in manifest:
        ds=load(root/e["path"]); dims=ds["id"]; sizes=ds["size"]
        axes={d:codes(ds["dimension"][d]) for d in dims}
        q=next(d for d in dims if d not in ("Region","MedBakgrund","ContentsCode","Tid"))
        for d,k in (("Region","regions"),("MedBakgrund","backgrounds"),("ContentsCode","measures")):
            catalog[k].update(ds["dimension"][d]["category"]["label"])
        key=e["table"]+":"+e["question"]
        catalog["questions"][key]={"table":e["table"],"label":ds["dimension"][q]["category"]["label"][e["question"]]}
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
        path=Path(e["path"])
        write(out/path,{"backgrounds":axes["MedBakgrund"],"measures":axes["ContentsCode"],"regions":rows})
        catalog["questions"][key].setdefault("files",{})[e["year"]]=e["path"]
    write(out/"catalog.json",catalog)
    print("Webbfiler:",len(manifest),"Frågor:",len(catalog["questions"]))
if __name__=="__main__": main()
