import json, math, itertools
from pathlib import Path
from collections import Counter, defaultdict
root=Path("site-data")
cat=json.loads((root/"catalog.json").read_text())
assert cat["result_policy"]=="direct_scb_only_v1"
assert "00" in cat["regions"]
years=cat["years"]
groups={"gender":["010","020"],"income":["170","180","190"],"age":["030","040","050","060"],"locality":["100","110","120"]}
def load(r,y):
    return json.loads((root/"regions"/r/(y+".json")).read_text())
def get(bundle,q,y,r,b):
    ds=bundle.get(q["files"].get(y,""),{})
    if b not in ds.get("backgrounds",[]): return (None,None)
    i=ds["backgrounds"].index(b)
    row=ds.get("regions",{}).get(r,{})
    def at(k):
        a=row.get(k,[])
        return a[i] if i<len(a) else None
    return (at("result"),at("uncertainty")) if at("provenance")=="SCB" else (None,None)
def valid(x):
    return isinstance(x,(int,float)) and math.isfinite(x)
def contrast(a,b):
    if not all(valid(x) for x in (*a,*b)) or min(a[1],b[1])<0: return None
    return (b[0]-a[0],a[1]+b[1])
def sign(x):
    return 1 if x>1e-9 else -1 if x< -1e-9 else 0
def classify(l,n,t):
    if any(x is None for x in l+n): return "missing"
    d,u=l[0]; e,v=n[0]
    if abs(e)<=v+1e-9 or not sign(d): return "unclear"
    if sign(d)!=sign(e): return "red"
    if any(abs(b)>w+1e-9 and sign(a)!=sign(b) for (a,z),(b,w) in zip(l,n)): return "yellow"
    return "green" if abs(d-e)<=t+1e-9 else "yellow"
assert classify([(5,20)],[(5,1)],2)=="green"
assert classify([(-5,20)],[(5,1)],2)=="red"
assert classify([(5,1)],[(5,5)],2)=="unclear"
assert classify([None],[(5,1)],2)=="missing"
assert classify([(5,1)],[(9,1)],2)=="yellow"
assert classify([(5,1)],[(9,1)],5)=="green"
national={y:load("00",y) for y in years}
counts=defaultdict(Counter)
def record(kind,r,y,l,n):
    typ="municipality" if len(r)==4 else "county"
    for region in [typ]+(["Lulea"] if r=="2580" else []):
        c=counts[(kind,region,y)]
        c["total"]+=1
        c["local_values_and_margins"]+=all(x is not None for x in l)
        c["national_values_and_margins"]+=all(x is not None for x in n)
        c["local_clear"]+=bool(l[0] and abs(l[0][0])>l[0][1]+1e-9)
        classes=[classify(l,n,t) for t in (2,5,10)]
        for t,k in zip((2,5,10),classes): c[f"M{t}_{k}"]+=1
        c["switch_2_5"]+=classes[0]!=classes[1]
        c["switch_5_10"]+=classes[1]!=classes[2]
for r in cat["regions"]:
    if r=="00" or len(r) not in (2,4): continue
    local={y:load(r,y) for y in years}
    participation=[y for y in years if any(valid(get(local[y],q,y,r,"000")[0]) for q in cat["questions"].values())]
    for key,q in cat["questions"].items():
        for y in years:
            if y not in q["files"]: continue
            for kind,bs in groups.items():
                pairs=[(0,len(bs)-1)]+[p for p in itertools.combinations(range(len(bs)),2) if p!=(0,len(bs)-1)]
                def cs(bundle,region):
                    vals=[get(bundle,q,y,region,b) for b in bs]
                    return [contrast(vals[i],vals[j]) for i,j in pairs]
                record(kind,r,y,cs(local[y],r),cs(national[y],"00"))
        if len(participation)<2 or "korruption" in q.get("scb_label", q["label"]).lower(): continue
        last=participation[-1]
        for kind,first in [("time_long",participation[0]),("time_previous",participation[-2]),("time_calendar",str(int(last)-1))]:
            if first not in years: continue
            def tc(bundles,region):
                return [contrast(get(bundles[first],q,first,region,"000"),get(bundles[last],q,last,region,"000"))]
            record(kind,r,last,tc(local,r),tc(national,"00"))
out=Path("audit");out.mkdir(exist_ok=True)
rows=[dict(page=k[0],region_type=k[1],year=k[2],**v) for k,v in sorted(counts.items())]
(out/"national-pattern-sensitivity.json").write_text(json.dumps(rows,indent=2))
for kind in sorted(set(k[0] for k in counts)):
    for typ in ("municipality","county","Lulea"):
        c=Counter()
        for k,v in counts.items():
            if k[:2]==(kind,typ): c.update(v)
        print(kind,typ,json.dumps(dict(c),sort_keys=True))
assert rows
