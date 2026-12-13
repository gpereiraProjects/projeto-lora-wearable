"""Compara features e scores C++ compilados nativamente com Python em todas as janelas."""
import argparse,hashlib,json,os,shutil,subprocess,tempfile
from pathlib import Path
import joblib,numpy as np
import experimentar as base
import experimentar_v21 as v
HERE=Path(__file__).resolve().parent

def find_compiler():
 compiler=shutil.which('g++')
 if compiler:return compiler
 if os.name=='nt':
  msys=Path(os.environ.get('SystemDrive','C:') + '/')/'msys64'
  for toolchain in ('ucrt64','mingw64'):
   candidate=msys/toolchain/'bin/g++.exe'
   if candidate.is_file():return str(candidate)
 return None

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--compiler',default=find_compiler(),help='Compilador C++17; deteta g++ no PATH e, no Windows, MSYS2');args=ap.parse_args()
 if not args.compiler:ap.error('Instalar g++ ou indicar --compiler <compilador>')
 args.compiler=shutil.which(args.compiler) or args.compiler
 for name in ('fall_model.h','fall_features.h'):
  candidate=(HERE/'resultado_v21_producao'/name).read_bytes()
  installed=(base.ROOT/'firmware/wearable/src/headers/fall_ml'/name).read_bytes()
  if hashlib.sha256(candidate).digest()!=hashlib.sha256(installed).digest():raise ValueError(f'Header instalado difere do testado: {name}')
 records,_=base.load_records();model=joblib.load(HERE/'resultado_v21_producao/v21a.joblib');wins=v.windows(records,200)
 matrices=np.stack([records[w[0]]['values'][w[1]:w[1]+200] for w in wins]).astype('<f4');python=np.stack([w[3] for w in wins]);ref=model.predict_proba(python)[:,1]; peaks=np.array([w[4] for w in wins]);
 with tempfile.TemporaryDirectory() as d:
  exe=Path(d)/'paridade.exe';source=Path(d)/'input.bin';target=Path(d)/'output.bin';source.write_bytes(matrices.tobytes())
  env=os.environ.copy();env['PATH']=str(Path(args.compiler).parent)+os.pathsep+env.get('PATH','')
  subprocess.run([args.compiler,'-std=c++17','-O2','-Wall','-Wextra','-Werror',str(HERE/'paridade_v21.cpp'),'-o',str(exe)],check=True,env=env)
  with source.open('rb') as fi,target.open('wb') as fo:subprocess.run([str(exe)],stdin=fi,stdout=fo,check=True,env=env)
  c=np.fromfile(target,dtype='<f4').reshape(-1,20)
 err=np.abs(python-c[:,:18]);diff=np.abs(ref-c[:,18]);th=json.loads((HERE/'resultado_v21_producao/metadados.json').read_text(encoding='utf-8'))['cv']['threshold']
 pyflag=(ref>=th)&(python[:,2]>=2)&(peaks>=55)&(peaks<=140);cp=(c[:,18]>=th)&(c[:,2]>=2)&(c[:,19]>=55)&(c[:,19]<=140)
 def confirm(flags):
  out=np.zeros(len(wins),dtype=bool);run=0;lastrecord=-1;prev=-25
  for i,w in enumerate(wins):
   if w[0]!=lastrecord or w[1]-prev!=25:run=0
   run=run+1 if flags[i] else 0
   if run>=2:out[i]=True;run=0
   lastrecord=w[0];prev=w[1]
  return out
 result={'windows':len(wins),'records':len(records),'max_abs_features':float(err.max()),'per_feature':dict(zip(v.NAMES,err.max(axis=0).astype(float).tolist())),'max_abs_score':float(diff.max()),'peak_idx_mismatches':int(np.count_nonzero(peaks!=c[:,19])),'window_decision_mismatches':int(np.count_nonzero(pyflag!=cp)),'confirmation_mismatches':int(np.count_nonzero(confirm(pyflag)!=confirm(cp))),'score_diff_windows_above_1e-5':int(np.count_nonzero(diff>1e-5))}
 (HERE/'resultado_v21_producao/paridade.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result,indent=2));
 if (result['peak_idx_mismatches'] or result['window_decision_mismatches'] or result['confirmation_mismatches']
     or result['max_abs_features']>1e-4 or result['max_abs_score']>1e-5):raise SystemExit('PARIDADE FALHOU')
if __name__=='__main__':main()
