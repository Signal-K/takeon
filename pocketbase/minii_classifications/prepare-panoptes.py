#!/usr/bin/env python3
"""Read only Panoptes acquisition for the isolated Minii review. Never posts classifications.
Known historical gold reference + a current active set's unlabeled review subject.
Source convention follows earlier Star Sailors API version/ordered locations.
"""
import argparse,concurrent.futures,datetime,hashlib,io,json,urllib.request,urllib.parse
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parent
REF=json.loads((ROOT/'asteroid-reference.json').read_text())
CANDIDATE_PIN=json.loads((ROOT/'panoptes-candidate-source.json').read_text())
API='https://panoptes.zooniverse.org/api/'
PROJECT=19413; WORKFLOW=22354; KNOWN=123233252; ACTIVE_SET=149187; CANDIDATE=128047149
ACCEPT='application/vnd.api+json; version=1'
MEDIA_HOST='panoptes-uploads.zooniverse.org'

def read(path):
    url=urllib.parse.urljoin(API,path)
    assert url.startswith(API)
    req=urllib.request.Request(url,headers={'Accept':ACCEPT,'User-Agent':'Minii Star Sailors isolated observation review'},method='GET')
    with urllib.request.urlopen(req,timeout=45) as r:
        if r.status!=200:raise ValueError('Panoptes read failed')
        return json.load(r)

def fetch_frame(url):
    u=urllib.parse.urlsplit(url)
    if u.scheme!='https' or u.hostname!=MEDIA_HOST or not u.path.startswith('/subject_location/') or not u.path.endswith('.png') or u.username or u.password:raise ValueError('Unexpected Panoptes location')
    req=urllib.request.Request(url,headers={'User-Agent':'Minii Star Sailors isolated observation review','Accept':'image/png'},method='GET')
    with urllib.request.urlopen(req,timeout=45) as r:
        final=urllib.parse.urlsplit(r.geturl())
        if r.status!=200 or final.scheme!='https' or final.hostname!=MEDIA_HOST:raise ValueError('Unexpected Panoptes frame response')
        b=r.read(3_000_001)
    if len(b)>3_000_000 or b[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('Unexpected image type/size')
    img=Image.open(io.BytesIO(b));img.verify();size=Image.open(io.BytesIO(b)).size
    if size!=(790,790):raise ValueError(f'Unexpected prepared image dimensions {size}')
    return b

def ordered(subject):
    loc=subject.get('locations')
    if not isinstance(loc,list) or len(loc)!=4 or any(not isinstance(a,dict) or set(a)!={'image/png'} for a in loc):raise ValueError('Exactly four ordered PNG locations required')
    return [a['image/png'] for a in loc]

def obj(path,field):
    a=read(path)[field]
    if len(a)!=1:raise ValueError('Unexpected Panoptes result count')
    return a[0]

def fetch_all(output):
    # An explicitly requested fresh acquisition must fail closed instead of serving stale manifest bytes.
    (output/'panoptes-acquisition.json').unlink(missing_ok=True)
    specs=[(f'projects/{PROJECT}','projects'),(f'workflows/{WORKFLOW}','workflows'),(f'subject_sets/{ACTIVE_SET}','subject_sets'),(f'subjects/{KNOWN}','subjects'),(f'subjects/{CANDIDATE}','subjects')]
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as p:project,workflow,subject_set,known,candidate=list(p.map(lambda a:obj(*a),specs))
    assert int(project['id'])==PROJECT and project['slug']=='fulsdavid/the-daily-minor-planet' and str(WORKFLOW) in project['links']['active_workflows']
    assert int(workflow['id'])==WORKFLOW and int(workflow['links']['project'])==PROJECT and workflow['active'] is True
    task=workflow['tasks']['T0'];assert task['type']=='single' and [a['label'] for a in task['answers']]==['Yes','No'] and task['question']=='Is this a real object?'
    assert int(subject_set['id'])==ACTIVE_SET and int(subject_set['links']['project'])==PROJECT and str(WORKFLOW) in subject_set['links']['workflows'] and str(ACTIVE_SET) in workflow['links']['subject_sets']
    for s,id in [(known,KNOWN),(candidate,CANDIDATE)]:assert int(s['id'])==id and int(s['links']['project'])==PROJECT
    assert str(known['metadata']['#feedback_1_answer'])=='0' and known['metadata']['!sDesig']=='(141784) 2002 NV13'
    assert str(ACTIVE_SET) in candidate['links']['subject_sets'] and not any(k.startswith('#feedback_') for k in candidate['metadata'])
    subjects=[(known,'known',KNOWN),(candidate,'candidate',CANDIDATE)]
    urls=[u for s,mode,id in subjects for u in ordered(s)]
    if len(set(urls))!=8:raise ValueError('Duplicate source location')
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as p:buffers=list(p.map(fetch_frame,urls))
    # Stage bytes and manifest only after ALL verification, no synthetic or fallback images.
    records=[]
    for n,(s,mode,id) in enumerate(subjects):
        frames=[]
        for i,b in enumerate(buffers[n*4:n*4+4]):
            name=f'frame-{i+1}.png' if mode=='known' else f'candidate-{i+1}.png'
            sha=hashlib.sha256(b).hexdigest()
            if mode=='known' and (sha!=REF['frames'][i]['sha256'] or len(b)!=REF['frames'][i]['size']):raise ValueError('Known reference archive changed; do not reuse calibration')
            if mode=='candidate':
                pin=CANDIDATE_PIN['frames'][i]
                if sha!=pin['sha256'] or len(b)!=pin['size'] or urls[n*4+i]!=pin['sourceUrl']:raise ValueError('Candidate archive differs from verified source pin; no substitute')
            frames.append({'file':name,'sha256':sha,'size':len(b),'width':790,'height':790,'ordinal':i+1,'sourceUrl':urls[n*4+i]})
        records.append({'kind':mode,'subjectId':id,'setId':int(s['links']['subject_sets'][0]),'frameCount':4,'frames':frames,'observedDate':'2020-02-01' if mode=='known' else '2026-12-27','goldVerified':mode=='known','activeWorkflowSet':mode=='candidate'})
    d=output;d.mkdir(parents=True,exist_ok=True)
    for n,r in enumerate(records):
        for i,f in enumerate(r['frames']):(d/f['file']).write_bytes(buffers[n*4+i])
    manifest={'provider':'Zooniverse Panoptes','projectId':PROJECT,'projectName':'The Daily Minor Planet','projectSlug':project['slug'],'workflowId':WORKFLOW,'workflowVersion':workflow['version'],'taskId':'T0','question':task['question'],'answers':['Yes','No'],'retrievedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source':'https://www.zooniverse.org/projects/fulsdavid/the-daily-minor-planet','requests':'read-only GET; no partner submission','records':records}
    (d/'panoptes-acquisition.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print('PASS Panoptes project 19413 / active workflow 22354 version '+workflow['version']+' T0 Yes/No')
    print('PASS known historical subject 123233252: 4 exact PNG hashes match calibrated reference')
    print('PASS actual active set 149187 subject 128047149: 4 ordered original PNGs, no gold label')
    print('PASS eight verified PNGs; GET only; no third-party classification; no auth required')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--read-only-review',action='store_true');p.add_argument('--output',required=True,type=Path);a=p.parse_args()
    if not a.read_only_review:raise SystemExit('Explicit local read-only review required')
    fetch_all(a.output.resolve())
