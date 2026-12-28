import json,glob
d={}
for f in sorted(glob.glob('after/m-*.json')):
    for r in json.load(open(f)): d[(r['slug'],r['w'],r['theme'])]=r
json.dump(list(d.values()),open('after/metrics.json','w')); print(len(d))
