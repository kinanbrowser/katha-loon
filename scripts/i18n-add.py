# usage: python3 scripts/i18n-add.py file.json  ({"a.b.c": ["ar","en"], ...}) — merges keys into src/i18n/{ar,en}.json
import json,sys,collections
add=json.load(open(sys.argv[1]))
for i,lang in enumerate(['ar','en']):
  p=f'src/i18n/{lang}.json'; d=json.load(open(p),object_pairs_hook=collections.OrderedDict)
  for k,v in add.items():
    o=d; parts=k.split('.')
    for x in parts[:-1]: o=o.setdefault(x,collections.OrderedDict())
    o[parts[-1]]=v[i]
  json.dump(d,open(p,'w'),ensure_ascii=False,indent=2); open(p,'a').write('\n')
