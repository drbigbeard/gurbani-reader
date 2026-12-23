"""Read-only comparison of a new public reader export with the v18 reference.
Run python3 scripts/compare-refresh.py NEW/imports > changes.json. Exit 2 requires review.
"""
from pathlib import Path
import hashlib,json,sys
def digest(v):
    return hashlib.sha256(json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()
data=Path(__file__).resolve().parent.parent/'data'/'owner-layer'
def contents(path):
    return json.loads(path.read_text(encoding='utf-8'))
def unique(rows,key):
    result={}
    for row in rows:
        k=str(row[key])
        if k in result: raise ValueError('Duplicate identifier '+k)
        result[k]=digest(row)
    return result
def load(source):
    root=source/'tggsp-raw'
    result={}
    for folder in sorted(root.iterdir()):
        if not folder.is_dir():continue
        count=None
        def rows():
            nonlocal count
            for path in sorted(folder.glob('*.json')):
                page=contents(path)
                if count is None:count=page['@odata.count']
                if count!=page['@odata.count']:raise ValueError('Unstable page count')
                yield from page['value']
        result[folder.name]=unique(rows(),'RowID')
        if len(result[folder.name])!=count:raise ValueError('Incomplete extract '+folder.name)
    result['provider']=unique(contents(source/'tggsp-provider.json')['records'],'id')
    return result
def compare(old,new):
    report={}
    for name in sorted(set(old)|set(new)):
        a,b=old.get(name,{}),new.get(name,{})
        report[name]={'previous':len(a),'current':len(b),'added':sorted(b.keys()-a.keys()),'removed':sorted(a.keys()-b.keys()),'changed':sorted(k for k in a.keys()&b.keys() if a[k]!=b[k])}
    return report
if __name__=='__main__':
    import gzip
    with gzip.open(data/'reference-v18.json.gz','rt') as f:old=json.load(f)
    changes=compare(old,load(Path(sys.argv[1])))
    affected={k for what in ['added','removed','changed'] for k in changes['provider'][what]}
    keys={':'.join(k.split(':')[1:4]) for k in affected}
    rules=contents(data/'tggsp-held-back.json')
    stop=any(x[k] for x in changes.values() for k in ['added','removed','changed'])
    print(json.dumps({'result':'review before import' if stop else 'unchanged','records':changes,
          'affectedApprovedPassages':sorted(keys&contents(data/'tggsp-approved-baseline.json')['passages'].keys()),
          'affectedHeldPassages':sorted(keys&rules['passages'].keys()),
          'affectedSelectedLines':sorted(keys&rules['translationLinesOnly'].keys())},indent=2))
    sys.exit(2 if stop else 0)
