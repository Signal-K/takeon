#!/usr/bin/env python3
"""Real TakeOn binary and real synthetic shared PocketBase auth hub, no production."""
import os,json,secrets,subprocess,time,sqlite3,urllib.request,urllib.error,pathlib,hashlib,io,sys,threading
from PIL import Image,ImageChops
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
ROOT=pathlib.Path(__file__).resolve().parents[2]; PB=pathlib.Path(os.environ.get('MINII_HUB_PB_BINARY',ROOT.parent/'minii-auth-audit/pbv2/pocketbase')).resolve(); GAME=pathlib.Path(os.environ.get('MINII_GAME_REVIEW',ROOT.parent/'minii-classifications-review')).resolve(); BIN=pathlib.Path(os.environ.get('TAKEON_BACKEND_BIN',ROOT/'proof/takeon-backend')).resolve(); RUN=pathlib.Path(os.environ.get('MINII_REHEARSAL_DIR',ROOT/'proof/native-rehearsal')).resolve();RESUME=os.environ.get("MINII_RESUME")=="1";RUN.mkdir(parents=True,exist_ok=RESUME)
HUB='http://127.0.0.1:18783';SPOKE='http://127.0.0.1:18784';API='/api/minii/science/v1/';COL='/api/minii/classifications/v1'
def call(url,method='GET',data=None,token='',expect=200,raw=False):
 req=urllib.request.Request(url,method=method,headers={**({'Authorization':token} if token else {}),**({'Content-Type':'application/json'} if data is not None else {})},data=json.dumps(data).encode() if data is not None else None)
 try:
  with urllib.request.urlopen(req,timeout=45) as r:s=r.status;b=r.read()
 except urllib.error.HTTPError as e:s=e.code;b=e.read()
 assert s in (expect if isinstance(expect,tuple) else (expect,)),(url,s,expect,b[:200])
 return b if raw else json.loads(b)
def h(p,*a,**k):return call(HUB+p,*a,**k)
def s(p,*a,**k):return call(SPOKE+p,*a,**k)
def m(p,*a,**k):return s(API+p,*a,**k)
def start(cmd,cwd,env,url):
 f=open(RUN/'servers-private.log','a');q=subprocess.Popen(cmd,cwd=cwd,env=env,stdout=f,stderr=f)
 for i in range(200):
  if q.poll()!=None:raise RuntimeError('server exited '+str(q.returncode))
  try:call(url)
  except Exception:time.sleep(.1);continue
  return q,f
 raise RuntimeError('server not healthy')
def stop(q,f):q.terminate();q.wait(timeout=10);f.close()
email='hub-fixture-'+secrets.token_hex(5)+'@example.test';pw=secrets.token_hex(24)
hubdir=RUN/'hub';spokedir=RUN/'spoke'
subprocess.run([str(PB),'superuser','create',email,pw,'--dir',str(hubdir)],check=True,stdout=subprocess.DEVNULL)
env={**os.environ,'SHARED_PB_URL':HUB,'MINII_PANOPTES_ARCHIVE_DIR':str(GAME/'private-fixtures'),'TAKEON_ALLOW_ANON':'true'}
q,f=start([str(PB),'serve','--http','127.0.0.1:18783','--dir',str(hubdir)],ROOT,os.environ,HUB+'/api/health')
sq=sf=None
try:
 admin=h('/api/collections/_superusers/auth-with-password','POST',{'identity':email,'password':pw})['token']
 def account():
  e='player-'+secrets.token_hex(5)+'@example.test';p=secrets.token_hex(24);u=h('/api/collections/users/records','POST',{'email':e,'password':p,'passwordConfirm':p,'verified':True},admin);a=h('/api/collections/users/auth-with-password','POST',{'identity':e,'password':p});assert a['record']['id']==u['id'];return u['id'],a['token']
 if RESUME:
  with sqlite3.connect(spokedir/'data.db') as db:
   uid=db.execute("SELECT userId FROM ss_minii_classifications WHERE decision='yes'").fetchone()[0]
   bid=db.execute("SELECT userId FROM ss_minii_classifications WHERE adapter='asteroid' AND decision='no'").fetchone()[0]
   cid=db.execute("SELECT userId FROM ss_minii_classifications WHERE adapter='tess'").fetchone()[0]
  def recover_fixture(user):
   old=h('/api/collections/users/records/'+user,token=admin);assert old['email'].endswith('@example.test')
   password=secrets.token_hex(24);h('/api/collections/users/records/'+user,'PATCH',{'password':password,'passwordConfirm':password},admin)
   a=h('/api/collections/users/auth-with-password','POST',{'identity':old['email'],'password':password});assert a['record']['id']==user;return a['token']
  A,B,C=[recover_fixture(user) for user in (uid,bid,cid)]
 else:uid,A=account();bid,B=account();cid,C=account()
 base=[str(BIN),'--dir',str(spokedir)]
 def cli(*args):subprocess.run([str(BIN),*args,'--dir',str(spokedir)],cwd=ROOT/'pocketbase',env=env,check=True,stdout=subprocess.DEVNULL)
 cli('migrate','up');cli('migrate','up')
 sq,sf=start([str(BIN),'serve','--http','127.0.0.1:18784','--dir',str(spokedir)],ROOT/'pocketbase',env,SPOKE+'/api/takeon/health')
 # Existing catalog/rover API stays available, anonymous mode doesn't unlock science.
 assert len(s('/api/takeon/catalog')['parts'])>0
 m('receipts',expect=401);m('receipts',token='fake',expect=401)
 if RESUME:
  accepted={'receipt':m('receipts',token=C)['receipts'][0]}
 else:
  ch=m('challenge','POST',{'sector':1,'adapter':'archive'},C)
  cmd={'challengeId':ch['challengeId'],'requestId':secrets.token_hex(16),'decision':'transit','start':'1331.69549347','end':'1331.83576943'}
  m('evidence','POST',cmd,B,expect=404)
  # DB trigger simulates failure AFTER classification Save but BEFORE session commit, must rollback both.
  with sqlite3.connect(spokedir/'data.db') as db:db.execute("CREATE TRIGGER fail_test_session BEFORE UPDATE ON ss_minii_observation_sessions BEGIN SELECT RAISE(ABORT,'injected state failure'); END")
  m('evidence','POST',cmd,C,expect=503)
  assert not s(COL,token=C)['items']
  with sqlite3.connect(spokedir/'data.db') as db:db.execute("DROP TRIGGER fail_test_session")
  accepted=m('evidence','POST',cmd,C);assert accepted['status']=='accepted'
  assert m('evidence','POST',cmd,C)==accepted
  assert len(s(COL,token=C)['items'])==1 and m('receipts',token=C)['receipts']==[accepted['receipt']]
  print('PASS actual TakeOn single DB transaction: injected state failure rolled back classification + receipt; retry/replay yields exactly one',flush=True)
 # Actual same player shared IDs, private source retrieval, no direct PB access.
 def inspect_rows(tok,foreign,user):
  rows=s(COL,token=tok)['items']
  for r in rows:
   assert r['userId']==user and not r['partnerSubmitted'] and not r['scienceValidated'] and not r['campaignCredit']
   s(COL+'/'+r['id'],token=foreign,expect=404)
   s('/api/collections/ss_minii_classifications/records/'+r['id'],token=tok,expect=403)
   for i,frame in enumerate(r['renderManifest']['frames'],1):
    ims=[]
    for kind in ['source','annotated']:
     path=COL+'/'+r['id']+'/file/'+kind+'/'+str(i)
     s(path,token=foreign,expect=404);s(path,expect=404)
     data=s(path,token=tok,raw=True)
     assert hashlib.sha256(data).hexdigest()==frame[kind+'Sha256']
     im=Image.open(io.BytesIO(data));assert im.size==(frame['width'],frame['height']) and im.format=='PNG';ims.append(im.convert('RGB'))
     # actual raw PB store cannot be retrieved without owner custom route
     rawpath='/api/files/'+r['collectionId']+'/'+r['id']+'/'+r['sourceImages' if kind=='source' else 'annotatedImages'][i-1]
     s(rawpath,token=tok,expect=(403,404),raw=True)
     (RUN/f'{r["subjectId"]}-{r["decision"]}-{r["id"]}-{kind}-{i}.png').write_bytes(data)
    marked=r['adapter']=='tess' or any(m['ordinal']==i for m in r['annotations']['marks'])
    assert (ImageChops.difference(*ims).getbbox() is not None)==marked
  return rows
 # Browser normal launch has the old unchanged game PCK, but ALL API traffic proxied to real Go app.
 class Proxy(BaseHTTPRequestHandler):
  def do_GET(self):self.go()
  def do_POST(self):self.go()
  def go(self):
   if self.path.startswith('/api/'):
    body=self.rfile.read(int(self.headers.get('Content-Length','0'))) if self.command=='POST' else None
    req=urllib.request.Request(SPOKE+self.path,method=self.command,headers={k:v for k,v in self.headers.items() if k.lower() in ('authorization','content-type')},data=body)
    try:
     with urllib.request.urlopen(req,timeout=40) as r:code=r.status;ct=r.headers.get('Content-Type');b=r.read()
    except urllib.error.HTTPError as e:code=e.code;ct=e.headers.get('Content-Type');b=e.read()
   else:
    from urllib.parse import urlsplit,unquote
    path=unquote(urlsplit(self.path).path);path='/index.html' if path=='/' else path
    file=(GAME/'web'/path.lstrip('/')).resolve()
    if not str(file).startswith(str(GAME/'web')+'/') or not file.is_file():self.send_error(404);return
    b=file.read_bytes();ct={'.html':'text/html','.js':'application/javascript','.wasm':'application/wasm','.pck':'application/octet-stream'}.get(file.suffix,'application/octet-stream');code=200
    if path=='/index.html':b=b.replace(b'return window.reviewSession}',b'return sessionStorage.getItem("minii-shared-account-review-token")||""}')
   self.send_response(code);self.send_header('Content-Type',ct or 'application/octet-stream');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
  def log_message(self,*args):pass
 proxies=[]
 for port in (3193,3194):
  http=ThreadingHTTPServer(('127.0.0.1',port),Proxy);threading.Thread(target=http.serve_forever,daemon=True).start();proxies.append(http)
 def browser(script,token,*args,safe=False):
  ee={**os.environ,'MINII_TEST_USER_TOKEN':token,'PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS':'1','PLAYWRIGHT_BROWSERS_PATH':os.environ.get('PLAYWRIGHT_BROWSERS_PATH','/tmp/minii-webkit-browsers'),'TMPDIR':str(RUN),'MINII_SAFE':'1' if safe else ''}
  if not safe:ee.pop('MINII_SAFE',None)
  with open(RUN/(script+'-'+(args[0] if args else 'portrait')+'.log'),'w') as out:
   subprocess.run([sys.executable,'tools/'+script,*args],cwd=GAME,env=ee,stdout=out,stderr=out,check=True,timeout=300)
  print('PASS real TakeOn native backend via browser',script,args,flush=True)
 if not RESUME:
  browser('test-panoptes-play.py',A,safe=True)
  browser('test-panoptes-play.py',B,'landscape')
 for tok,foreign,user,decision in [(A,B,uid,'yes'),(B,A,bid,'no')]:
  rows=inspect_rows(tok,foreign,user);assert len(rows)==2
  candidate=next(r for r in rows if not r['practice']);assert candidate['decision']==decision and len(candidate['annotations']['marks'])==4
 print('PASS actual owner-only protected full source and annotated images on both orientations',flush=True)
 did,D=account();browser('test-existing-tess.py',D,'phone-landscape');rows=inspect_rows(D,A,did);assert sorted((r['decision'],r['assessment']) for r in rows)==[('no_signal','no_detection_in_window'),('transit','catalog_consistent_event'),('transit','reference_mismatch')]
 print('PASS TESS measured positive, mismatch, and no detection stored on native TakeOn',flush=True)
 # Additional native negative with no coordinates, and scientific mismatch/idempotent conflict.
 eid,E=account();ref=json.loads((ROOT/'pocketbase/minii_classifications/asteroid-reference.json').read_text())
 practice=m('asteroid/challenge','POST',{'lesson':'asteroid-motion-01'},E)
 for frm in practice['frames']:m('asteroid/frame/'+practice['challengeId']+'/'+frm['id'],token=E,raw=True)
 marks=[{'frameId':f['id'],'x':r[0]/790,'y':r[1]/790,'refX':r[2]/790,'refY':r[3]/790} for f,r in zip(practice['frames'],ref['reference'])]
 command={'challengeId':practice['challengeId'],'requestId':secrets.token_hex(16),'decision':'no_motion','marks':marks}
 assert m('asteroid/evidence','POST',command,E)['status']=='review'
 assert m('asteroid/evidence','POST',command,E)['status']=='review'
 m('asteroid/evidence','POST',{**command,'decision':'motion'},E,expect=409)
 assert m('asteroid/evidence','POST',{**command,'decision':'motion','requestId':secrets.token_hex(16)},E)['status']=='accepted'
 live=m('asteroid/candidate/challenge','POST',{'lesson':'asteroid-candidate-review-01'},E)
 for frm in live['frames']:m('asteroid/candidate/frame/'+live['challengeId']+'/'+frm['id'],token=E,raw=True)
 assert m('asteroid/candidate/evidence','POST',{'challengeId':live['challengeId'],'requestId':secrets.token_hex(16),'decision':'no','marks':[]},E)['status']=='recorded'
 rows=inspect_rows(E,A,eid);assert sorted((r['decision'],r['assessment'],r['practice']) for r in rows)==[('motion','known_motion_reference_matched',True),('no','local_candidate_review_recorded',False),('no_motion','reference_mismatch',True)]
 assert next(r for r in rows if r['decision']=='no')['annotations']['marks']==[]
 print('PASS native known mismatch stored once, changed same request conflicts, corrected decision separate, ungraded candidate No/no marks retained all four source planes',flush=True)
 for p in proxies:p.shutdown();p.server_close()
 stop(sq,sf);sq=sf=None
 sq,sf=start([str(BIN),'serve','--http','127.0.0.1:18784','--dir',str(spokedir)],ROOT/'pocketbase',env,SPOKE+'/api/takeon/health')
 assert m('asteroid/status',token=A)['completed'] and m('asteroid/candidate/status',token=A)['completed'] and m('receipts',token=C)['receipts']==[accepted['receipt']]
 print('PASS real backend restart recovers persisted records and receipts; no external project writes',flush=True)
finally:
 if sq:stop(sq,sf)
 stop(q,f)
