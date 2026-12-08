import itertools,re,json,os
from pathlib import Path
from inventory import get,V2
from download import codes,at,post_data

def municipal(r):
    return bool(re.fullmatch(r"(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}",r)) and not r.endswith("00")

def norm(s): return " ".join(s.casefold().split())

def fetch_population(catalog,out):
    cache=Path('data/population-cache.json')
    saved=json.loads(cache.read_text()) if cache.exists() and os.environ.get('FULL_REFRESH')!='1' else {'years':{},'sources':{}}
    result={y:v for y,v in saved['years'].items() if y in catalog['years']}
    sources={y:v for y,v in saved['sources'].items() if y in result}
    for tid,years in [("TAB628",[y for y in catalog["years"] if y not in result])]:
        if not years: continue
        if os.environ.get('OFFLINE_DATA')=='1': raise RuntimeError('Befolkningsdata saknas i arkivet')
        meta=get(V2+"/tables/"+tid+"/metadata?lang=sv")
        dims=meta["id"]
        assert set(dims)=={"Region","Kon","ContentsCode","Tid"},(tid,dims)
        selection={}
        for d in dims:
            labels=meta["dimension"][d]["category"]["label"]
            if d=="Region":
                selection[d]=[r for r in codes(meta["dimension"][d]) if municipal(r)]
                assert len(selection[d])==290,(tid,len(selection[d]))
            elif d=="Tid":
                assert set(years)<=set(labels),(tid,years)
                selection[d]=years
            else:
                allowed={"Civilstand":{"totalt","samtliga","samtliga civilstånd"},"Alder":{"totalt","samtliga","samtliga åldrar","alla åldrar"},"Kon":{"totalt","samtliga","båda könen","män och kvinnor"},"ContentsCode":{"folkmängd"}}[d]
                matches=[k for k,v in labels.items() if norm(v) in allowed]
                assert matches==[{"Kon":"1+2","ContentsCode":"BE0101U2"}[d]],(tid,d,matches)
                assert len(matches)==1,(tid,d,matches,list(labels.items())[:15])
                selection[d]=matches
        ds=post_data(tid,selection)
        assert set(ds["id"])==set(dims)
        axes=[codes(ds["dimension"][d]) for d in ds["id"]]
        for d,axis in zip(ds["id"],axes): assert set(axis)==set(selection[d])
        for i,coords in enumerate(itertools.product(*axes)):
            c=dict(zip(ds["id"],coords)); y,r=c["Tid"],c["Region"];v=at(ds["value"],i)
            assert isinstance(v,(int,float)) and v>0 and int(v)==v,(tid,y,r,v)
            result.setdefault(y,{})[r]=int(v)
        for y in years:
            assert len(result[y])==290 and "2580" in result[y],(tid,y)
            sources[y]=tid
            print("Population",y,tid,len(result[y]),"Lulea",result[y]["2580"])
    assert set(result)==set(catalog["years"])
    cache.write_text(json.dumps({"years":result,"sources":sources},ensure_ascii=False),encoding="utf-8")
    path=Path(out)/"population.json"
    path.write_text(json.dumps({"years":result,"sources":sources,"reference":"31 december"},ensure_ascii=False),encoding="utf-8")
