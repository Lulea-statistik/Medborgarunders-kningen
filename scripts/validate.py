import argparse, json, math, collections, urllib.request, urllib.parse
from pathlib import Path
from download import codes, at, post_data

def load(p): return json.loads(p.read_text(encoding="utf-8"))
def cell(ds, coord):
    i=0
    for d,n in zip(ds["id"],ds["size"]):
        i=i*n+codes(ds["dimension"][d]).index(coord[d])
    return at(ds["value"],i)
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--offline',action='store_true')
    args=parser.parse_args()
    root=Path("data")
    manifest=load(root/"manifest.json")
    inventory=load(root/"inventory.json")
    seen=set(); coverage=collections.defaultdict(lambda: collections.Counter())
    labels={}; status=collections.Counter(); samples=[]
    for entry in manifest:
        key=(entry["table"],entry["year"],entry["question"])
        assert key not in seen,key
        seen.add(key)
        ds=load(root/entry["path"])
        dims=ds["id"]; sizes=ds["size"]; n=math.prod(sizes)
        assert n==entry["cells"],key
        v=ds["value"]; st=ds.get("status",{})
        assert len(v)==n if isinstance(v,list) else all(0<=int(i)<n for i in v)
        actual=sum(at(v,i) is not None for i in range(n))
        assert actual==entry["nonmissing"],key
        region=codes(ds["dimension"]["Region"])
        assert "2580" in region,key
        ix=dims.index("Region"); stride=math.prod(sizes[ix+1:])
        lu=region.index("2580")
        for i in range(n):
            value=at(v,i)
            if value is None: status[str(at(st,i))]+=1
            if (i//stride)%sizes[ix]==lu:
                coverage[entry["year"]]["cells"]+=1
                if value is not None: coverage[entry["year"]]["nonmissing"]+=1
        for d in dims:
            if d in ("Region","MedBakgrund","ContentsCode"):
                cat=ds["dimension"][d]["category"]
                labels.setdefault(entry["table"],{})[d]=cat.get("label",{})
        if not args.offline and entry["table"]=="TAB4470" and entry["question"]==next(e["question"] for e in manifest if e["table"]=="TAB4470"):
            sel={d:codes(ds["dimension"][d]) for d in dims}
            sel["Region"]=["2580"]
            check=post_data(entry["table"],sel)
            import itertools
            count=0
            for values in itertools.product(*(sel[d] for d in dims)):
                coord=dict(zip(dims,values))
                assert cell(ds,coord)==cell(check,coord),(key,coord)
                count+=1
            samples.append({"table":entry["table"],"year":entry["year"],"cells_checked":count})
    expected=set()
    for r in inventory:
        m=r["metadata_v2"]; tid=r["v2_id"]; dims=m["id"]
        t=m.get("role",{}).get("time",["Tid"])[0]
        q=next(d for d in dims if d not in ("Region","MedBakgrund","ContentsCode",t))
        for year in codes(m["dimension"][t]):
            if year.isdigit() and int(year)>=2021:
                for question in codes(m["dimension"][q]): expected.add((tid,year,question))
    assert seen==expected,(len(seen),len(expected))
    report={"cubes":len(seen),"lulea_coverage":coverage,"missing_status":status,"labels":labels,"repeat_api_checks":samples}
    Path("audit").mkdir(exist_ok=True)
    Path("audit/report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({k:v for k,v in report.items() if k!="labels"},ensure_ascii=False,indent=2))
    first=labels["TAB4470"]
    for d in ("MedBakgrund","ContentsCode"): print(d,json.dumps(first[d],ensure_ascii=False))
if __name__=="__main__": main()
