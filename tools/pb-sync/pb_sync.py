#!/usr/bin/env python3
"""Pin and materialize the two Star Sailors PocketBase services, never player data."""
import argparse, hashlib, json, os, pathlib, re, subprocess, tempfile, shutil, sys
P=pathlib.Path
LOCK=P(__file__).with_name('framework.lock.json')
def run(*cmd,cwd=None,env=None):
    return subprocess.check_output(cmd,cwd=cwd,env=env)
def sha(b): return hashlib.sha256(b).hexdigest()
def write_json(path,obj): path.write_text(json.dumps(obj,sort_keys=True,indent=2)+'\n')
def manifest(root):
    return {str(p.relative_to(root)):sha(p.read_bytes()) for p in sorted(root.rglob('*')) if p.is_file()}
def source_files(repo,spec):
    commit=spec['commit']; prefix=spec['source']+'/'
    if not re.fullmatch(r'[0-9a-f]{40}',commit): raise ValueError('Commit must be immutable SHA')
    if run('git','-C',str(repo),'rev-parse',commit+'^{commit}').decode().strip()!=commit: raise ValueError('Wrong source commit')
    entries=run('git','-C',str(repo),'ls-tree','-r','-z',commit,'--',spec['source']).split(b'\0')
    for raw in entries:
        if not raw: continue
        meta,path=raw.decode().split('\t',1); mode,kind,digest=meta.split()
        if not path.startswith(prefix): raise ValueError('Unexpected source path')
        rel=path[len(prefix):]; parts=P(rel).parts
        if not parts or any(x in ('..','.','pb_data','.git','node_modules') or x.startswith('.env') or x.endswith(('.db','.sqlite','.sqlite3','.pem','.key')) for x in parts): continue
        if kind!='blob' or mode not in ('100644','100755'): raise ValueError('Non-regular source: '+path)
        yield rel,run('git','-C',str(repo),'cat-file','blob',digest)
def check_version(root,spec):
    mod=(root/'go.mod').read_text()
    if not re.search(r'(?m)^\s*github.com/pocketbase/pocketbase\s+'+re.escape(spec['version'])+r'\s*$',mod): raise ValueError('Unexpected PocketBase version')
def hydrate(args):
    lock=json.loads(args.lock.read_text()); target=args.target.resolve()
    if target.exists(): raise ValueError('Target must not exist (no overwrite)')
    target.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent,prefix='.pb-sync-') as temp:
        stage=P(temp)/'bundle'; stage.mkdir()
        for name in args.services:
            spec=lock['services'][name]; repo=getattr(args,name+'_checkout')
            if repo is None:
                repo=P(temp)/name
                run('git','clone','--filter=blob:none','--no-checkout',spec['repository'],str(repo))
                run('git','-C',str(repo),'fetch','--depth','1','origin',spec['commit'])
            out=stage/name; out.mkdir()
            for rel,data in source_files(repo,spec):
                path=out/rel; path.parent.mkdir(parents=True,exist_ok=True); path.write_bytes(data)
            check_version(out,spec)
            hashes=manifest(out)
            if spec['files'] is not None and hashes!=spec['files']: raise ValueError(name+' source checksum drift')
            write_json(stage/(name+'.manifest.json'),{'commit':spec['commit'],'source':spec['source'],'repository':spec['repository'],'pocketbase':spec['version'],'files':hashes})
        write_json(stage/'framework.lock.json',lock)
        os.rename(stage,target)
def verify(root,name):
    lock=json.loads((root/'framework.lock.json').read_text()); spec=lock['services'][name]
    record=json.loads((root/(name+'.manifest.json')).read_text())
    if record['commit']!=spec['commit'] or record['pocketbase']!=spec['version'] or manifest(root/name)!=record['files'] or (spec['files'] is not None and record['files']!=spec['files']): raise ValueError('Manifest/source drift')
    check_version(root/name,spec)
    return spec
def isolated_env():
    # Explicit allowlist: do not inherit Fly, Clerk, Saily, PB, mail or API keys.
    env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','TMPDIR','GOTMPDIR','GOCACHE','GOMODCACHE','GOPROXY','GOTOOLCHAIN','GOPATH','SSL_CERT_FILE','SSL_CERT_DIR','SYSTEMROOT')}
    env.update({'SHARED_PB_URL':'http://127.0.0.1:8090','TAKEON_ALLOW_ANON':'false','GOWORK':'off','CGO_ENABLED':'0'})
    return env
def build(args):
    root=args.target.resolve(); spec=verify(root,args.service); binary=root/'bin'/args.service; binary.parent.mkdir(exist_ok=True)
    run(args.go,'build','-mod=readonly','-trimpath','-buildvcs=false','-o',str(binary),'.',cwd=root/args.service,env=isolated_env())
    write_json(root/'bin'/(args.service+'.json'),{'sha256':sha(binary.read_bytes()),'sourceManifest':sha((root/(args.service+'.manifest.json')).read_bytes())})
def execute(args):
    root=args.target.resolve(); spec=verify(root,args.service)
    binary=root/'bin'/args.service
    proof=json.loads((root/'bin'/(args.service+'.json')).read_text())
    if proof['sha256']!=sha(binary.read_bytes()) or proof['sourceManifest']!=sha((root/(args.service+'.manifest.json')).read_bytes()): raise ValueError('Binary drift')
    data=root/'data'/args.service; data.mkdir(parents=True,exist_ok=True)
    # Copy production loader files to cwd, but never modify original pinned source. Go migration registration still uses binary.
    runtime=root/'runtime'/args.service; runtime.mkdir(parents=True,exist_ok=True)
    migrations=runtime/'pb_migrations'
    src=root/args.service/'pb_migrations'
    if migrations.exists():
        if manifest(migrations)!=manifest(src): raise ValueError('Runtime migration drift')
    elif src.exists(): shutil.copytree(src,migrations)
    env=isolated_env()
    if args.service=='hub': raise ValueError('Hub runtime requires isolation: use compose (see README).')
    if args.action=='serve':
        cmd=[str(binary),'serve','--http=127.0.0.1:'+str(spec['port']),'--dir='+str(data)]
    else: cmd=[str(binary),'migrate','up','--dir='+str(data)]
    subprocess.run(cmd,cwd=runtime,env=env,check=True)
def compose(args):
    root=args.target.resolve()
    for name in ('hub','takeon'): verify(root,name)
    config={'name':'star-sailors-'+sha(str(root).encode())[:12],'services':{
        'hub':{'build':{'context':'./hub'},'ports':['127.0.0.1:8090:8090'],'environment':{'SHARED_PB_URL':'http://127.0.0.1:8090'},'volumes':['hub_data:/pb/pb_data'],'networks':['isolated'],'command':['sh','-ec','./starsailors-backend migrate up --dir=/pb/pb_data && exec ./starsailors-backend serve --http=0.0.0.0:8090 --dir=/pb/pb_data']},
        'takeon':{'build':{'context':'./takeon'},'ports':['127.0.0.1:8094:8094'],'environment':{'SHARED_PB_URL':'http://hub:8090','TAKEON_ALLOW_ANON':'false'},'volumes':['takeon_data:/app/pb_data'],'networks':['isolated'],'depends_on':{'hub':{'condition':'service_healthy'}},'command':['sh','-ec','/app/takeon migrate up --dir=/app/pb_data && exec /app/takeon serve --http=0.0.0.0:8094 --dir=/app/pb_data']}
    },'networks':{'isolated':{'internal':True}},'volumes':{'hub_data':{},'takeon_data':{}}}
    path=root/'compose.json'
    if path.exists() and json.loads(path.read_text())!=config: raise ValueError('Compose configuration drift; use a new bundle')
    write_json(path,config)
def main():
    ap=argparse.ArgumentParser(description=__doc__); s=ap.add_subparsers(dest='action',required=True)
    p=s.add_parser('pull');p.add_argument('target',type=P);p.add_argument('--lock',type=P,default=LOCK);p.add_argument('--services',nargs='+',choices=('hub','takeon'),default=['hub','takeon']);p.add_argument('--hub-checkout',type=P);p.add_argument('--takeon-checkout',type=P)
    p=s.add_parser('compose');p.add_argument('target',type=P)
    for op in ('verify','build','migrate','serve'):
        p=s.add_parser(op);p.add_argument('target',type=P);p.add_argument('service',choices=('hub','takeon'))
        if op=='build': p.add_argument('--go',default='go')
    a=ap.parse_args()
    try:
        if a.action=='pull': hydrate(a)
        elif a.action=='verify': verify(a.target.resolve(),a.service)
        elif a.action=='build': build(a)
        elif a.action=='compose': compose(a)
        else: execute(a)
        print('OK',a.action)
    except (ValueError,OSError,subprocess.CalledProcessError) as ex: sys.exit('pb-sync: '+str(ex))
if __name__=='__main__': main()
