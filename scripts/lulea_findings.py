"""Descriptive Lulea findings from audited website data."""
import json, statistics, collections
from pathlib import Path
def read(p): return json.loads(Path(p).read_text(encoding="utf-8"))
def main():
    root=Path("site-data")
    cat=read(root/"catalog.json")
    years=cat["years"]
    region="2580"
    summaries={y:read(root/"summary"/(y+".json")) for y in years}
    bundles={y:read(root/"regions"/region/(y+".json")) for y in years}
    def get(q,y,b):
        cube=bundles[y].get(q["files"].get(y,""),{})
        if b not in cube.get("backgrounds",[]): return None,None
        i=cube["backgrounds"].index(b)
        row=cube["regions"][region]
        return row["result"][i],row["uncertainty"][i]
    def median(xs): return round(statistics.median(xs),2) if xs else None
    positions=[]
    persistent=[]
    themes=collections.defaultdict(list)
    for k,q in cat["questions"].items():
        if "korruption" in q.get("scb_label", q["label"]).lower(): continue
        gaps=[]
        for y in years:
            x=summaries[y].get(k,{})
            v=x.get("values",{}).get(region)
            m=x.get("median")
            if v is not None and m is not None: gaps.append(v-m)
        if len(gaps)>=3:
            positions.append(dict(question=k,label=q["label"],years=len(gaps),median=median(gaps),above=sum(v>0 for v in gaps),below=sum(v<0 for v in gaps)))
        for b in cat["backgrounds"]:
            if b=="000": continue
            ds=[]; above=below=assessed=0
            for y in years:
                v,u=get(q,y,b); t,tu=get(q,y,"000")
                if v is None or t is None: continue
                ds.append(v-t)
                if u is None or tu is None: continue
                assessed+=1
                above+=v-u>t+tu+1e-9
                below+=v+u<t-tu-1e-9
            if (above>=3 and all(d>=-1e-9 for d in ds)) or (below>=3 and all(d<=1e-9 for d in ds)):
                persistent.append(dict(question=k,label=q["label"],group=b,group_label=cat["backgrounds"][b],assessed=assessed,above=above,below=below,median=median(ds)))
            a,_=get(q,years[0],b); t,_=get(q,years[0],"000")
            z,_=get(q,years[-1],b); u,_=get(q,years[-1],"000")
            if all(v is not None for v in [a,t,z,u]):
                themes[(q["table"],b)].append(abs(z-u)-abs(a-t))
    strength=sorted((x for x in positions if x["above"]==x["years"]),key=lambda x:-x["median"])[:10]
    weakness=sorted((x for x in positions if x["below"]==x["years"]),key=lambda x:x["median"])[:10]
    group_counts=[]
    for b,label in cat["backgrounds"].items():
        if b=="000":continue
        xs=[x for x in persistent if x["group"]==b]
        group_counts.append(dict(group=b,label=label,lower=sum(x["below"]>=3 for x in xs),higher=sum(x["above"]>=3 for x in xs)))
    thematic=[dict(theme=t,label=cat["tables"][t],group=b,group_label=cat["backgrounds"][b],matched=len(xs),median_absolute_gap_change=median(xs)) for (t,b),xs in themes.items()]
    report=dict(region=region,years=years,consistent_strengths=strength,consistent_weaknesses=weakness,group_counts=group_counts,persistent=sorted(persistent,key=lambda x:(-max(x["above"],x["below"]),-abs(x["median"]))),thematic=thematic)
    # Matched locality contrasts: same question, year and pair of groups.
    population=read(root/"population.json")["years"]
    locality=["100","110","120"]
    regional={}
    for y in years:
        pop=population.get(y,{})
        base=pop.get(region)
        ordered=sorted((r for r in pop if r!=region),key=lambda r:(abs(pop[r]-base),r)) if base else []
        peer_sets={"pop10":[r for r in ordered if abs(pop[r]-base)/base<=.10],
                   "pop25":[r for r in ordered if abs(pop[r]-base)/base<=.25],
                   "pop20":ordered[:20]}
        selected=set().union(*peer_sets.values())
        selected.add(region)
        # Read each question cube once, then retain only locality values.
        questions={}
        for k,q in cat["questions"].items():
            path=q["files"].get(y)
            if not path: continue
            cube=read(root/path)
            indices={b:cube["backgrounds"].index(b) for b in locality if b in cube["backgrounds"]}
            def pair(r,a,b):
                row=cube["regions"].get(r)
                if not row or a not in indices or b not in indices:return None
                va,vb=row["result"][indices[a]],row["result"][indices[b]]
                if va is None or vb is None:return None
                ua,ub=row["uncertainty"][indices[a]],row["uncertainty"][indices[b]]
                c="missing" if ua is None or ub is None else "above" if va-ua>vb+ub+1e-9 else "below" if va+ua<vb-ub-1e-9 else "overlap"
                return dict(a=va,b=vb,ua=ua,ub=ub,gap=round(va-vb,10),interval=c)
            pairs={}
            for a,b in [("100","110"),("100","120"),("110","120")]:
                own=pair(region,a,b)
                peers={r:p for r in selected if r!=region and (p:=pair(r,a,b)) is not None}
                pairs[a+"-"+b]={"own":own,"peers":peers}
            questions[k]={"label":q["label"],"theme":q["table"],"pairs":pairs}
        regional[y]={"population":base,"peer_sets":peer_sets,"peers":{r:{"label":cat["regions"].get(r,r),"population":pop[r]} for r in selected if r!=region},"questions":questions}
    report["locality"]=regional
    # Keep public results and audit identical; publish only after validation.
    (root/"lulea-findings.json").write_text(json.dumps(report,ensure_ascii=False),encoding="utf-8")
    Path("audit").mkdir(exist_ok=True)
    Path("audit/lulea-findings.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print("LULEA FINDINGS",json.dumps({**{k:v for k,v in report.items() if k!="locality"},"persistent":report["persistent"][:15],"thematic":sorted((x for x in thematic if x["matched"]>=3),key=lambda x:-abs(x["median_absolute_gap_change"]))[:15]},ensure_ascii=False))
if __name__=="__main__":main()
