import json,sys,collections
def load(d): return [r for r in json.load(open(f'{d}/metrics.json'))]
B=load('before'); A=load('after6')
def agg(rows, theme):
    rows=[r for r in rows if not r.get('error') and r['theme']==theme]
    out={}
    out['captures']=len(rows)
    out['font_avg']=sum(r['fontSizeCount'] for r in rows)/len(rows)
    out['font_max']=max(r['fontSizeCount'] for r in rows)
    allsizes=collections.Counter()
    for r in rows:
        for s,c in r['fontSizes']: allsizes[s]+=c
    out['font_distinct_site']=len(allsizes); out['font_sizes']=sorted(allsizes, key=lambda x: float(x))
    sp=sum(r['spacing']['n'] for r in rows); out['off4']=sum(r['spacing']['off4'] for r in rows)/sp; out['off8']=sum(r['spacing']['off8'] for r in rows)/sp
    ph=[r for r in rows if r['w']<700]
    out['tap_small_share']=sum(r['tapSmall'] for r in ph)/max(1,sum(r['taps'] for r in ph))
    out['hscroll']=[(r['slug'],r['w']) for r in rows if r['hscroll']]
    out['small_text']=sum(r['smallTextShare']*r['textChars'] for r in rows)/sum(r['textChars'] for r in rows)
    out['radius_avg']=sum(r['radiusCount'] for r in rows)/len(rows)
    out['shadow_avg']=sum(r['shadowCount'] for r in rows)/len(rows)
    return out
res={'before':agg(B,'light'),'after':agg(A,'dark'),'before_dark':agg(B,'dark'),'after_light':agg(A,'light')}
json.dump(res,open('stats.json','w'),indent=1)
for k,v in res.items(): print(k, {a:(round(b,3) if isinstance(b,float) else b) for a,b in v.items()})
errs=[(r['slug'],r['w'],r['theme'],r['error']) for r in B+A if r.get('error')]; print('errors',errs[:10])
