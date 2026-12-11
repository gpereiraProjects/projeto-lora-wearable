"""Treino experimental ADXL335. Executar com o Python do ambiente documentado."""
import argparse
import collections
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile

import joblib
import numpy as np
import scipy
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import LeaveOneGroupOut

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / 'firmware/FallDetectionModel/FallDetectionModel'
DATA = ROOT / 'firmware/calibracao/training_data/data'
OUT = ROOT / 'firmware/calibracao/treino/resultado'
ZERO = np.array([1644.127, 1616.073, 1736.710])
SENS = np.array([320.862, 323.142, 318.080])
PERIOD = 100
WIN = 200
STRIDE = 25
PEAK = 2.0
THRESHOLD = 0.8

spec = importlib.util.spec_from_file_location('fall_detector', SOURCE / 'fall_detector.py')
fd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fd)

def sample_windows(record, training):
    step = (25 if record['label'] == 'fall' else 100) if training else STRIDE
    for start in range(0, len(record['samples']) - WIN + 1, step):
        win = record['samples'][start:start + WIN]
        if training and record['label'] == 'fall' and np.linalg.norm(win, axis=1).max() < PEAK:
            continue
        yield start, win, fd.features(win)

def forest():
    return RandomForestClassifier(n_estimators=60, class_weight='balanced', min_samples_leaf=2, random_state=0, n_jobs=-1)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--compiler', default='g++')
    args = parser.parse_args()
    records = []
    paths = sorted(DATA.glob('*.csv'))
    if not paths:
        raise SystemExit('Sem CSV na pasta ' + str(DATA))
    for path in paths:
        label, person, stamp = path.stem.split('__', 2)
        raw = np.loadtxt(path, delimiter=',', skiprows=1, ndmin=2)
        if raw.shape[1] != 3 or len(raw) < WIN or not np.isfinite(raw).all():
            raise ValueError(f'CSV invalido: {path.name}')
        log = path.with_suffix('.log').read_text(encoding='utf-8-sig')
        start = re.search(r'^# inicio calibracao=nominal zero_mV=1650\.000,1650\.000,1650\.000 sens_mV_g=330\.000,330\.000,330\.000$', log, re.M)
        end = re.search(r'^# fim (.*)$', log, re.M)
        if not start or not end:
            raise ValueError(f'Log incompleto ou calibracao diferente: {path.name}')
        fields = dict(re.findall(r'(\w+)=([\d.]+)', end.group(1)))
        if int(fields['amostras']) != len(raw) or any(int(fields[k]) != 0 for k in ('slots_perdidos', 'linhas_descartadas', 'invalidas')):
            raise ValueError(f'Integridade falhou: {path.name}')
        samples = ((raw * 330.0 + 1650.0 - ZERO) / SENS).astype(np.float32)
        records.append(dict(path=path, label=label, person=person, stamp=stamp, samples=samples,
                            sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    train_rows=[]; stream_rows=[]
    for i,rec in enumerate(records):
        for start, win, feat in sample_windows(rec, True):
            train_rows.append((i, feat))
        for start, win, feat in sample_windows(rec, False):
            stream_rows.append((i, start, feat, win))
    X=np.asarray([r[1] for r in train_rows]); rid=np.asarray([r[0] for r in train_rows]);
    y=np.asarray([int(records[i]['label']=='fall') for i in rid]); people=np.asarray([records[i]['person'] for i in rid])
    SX=np.asarray([r[2] for r in stream_rows]); srid=np.asarray([r[0] for r in stream_rows]);
    report={'calibration':{'nominal_zero_mv':1650, 'nominal_sens_mv_g':330, 'zero_mv':ZERO.tolist(),'sens_mv_g':SENS.tolist(), 'conversion':'(g_nominal*330+1650-zero)/sens', 'sensor_supply_confirmed_by_user':True},
            'versions':{'python':platform.python_version(),'numpy':np.__version__,'scipy':scipy.__version__,'sklearn':sklearn.__version__,'joblib':joblib.__version__},
            'contract':{'fs_hz':100,'window_samples':200,'stream_step_samples':25,'trees':60,'peak_g':PEAK,'threshold':THRESHOLD,'clip':False,'cooldown_seconds':5},
            'records':len(records),'labels':dict(collections.Counter(r['label'] for r in records)),
            'people':dict(collections.Counter(r['person'] for r in records)),
            'train_windows':len(y),'train_fall_windows':int(y.sum()),'train_negative_windows':int((1-y).sum()),
            'sources':[{'file':r['path'].name,'sha256':r['sha256']} for r in records], 'folds':[],
            'limitations':['Apenas duas pessoas; sem teste independente final.', 'Janelas positivas de treino selecionadas por pico >=2g, sem anotacoes temporais independentes.', 'A avaliacao por gravacao assume uma queda em cada ficheiro fall e nao mede a latencia face ao evento.', 'Tempo negativo curto e segmentado; falsos alertas por hora sao apenas estimativa descritiva.', 'Timestamps por amostra nao disponiveis; gaps e paridade de temporizacao nao podem ser confirmados.']}
    for tr,te in LeaveOneGroupOut().split(X,y,people):
        clf=forest().fit(X[tr],y[tr]); test_person=people[te][0]
        indices=np.flatnonzero([records[i]['person']==test_person for i in srid]); feats=SX[indices]
        prob=clf.predict_proba(feats)[:,1]; gate=feats[:,2]>=PEAK; positive=(prob>=THRESHOLD)&gate
        rec_results=[]
        for i,rec in enumerate(records):
            if rec['person']!=test_person: continue
            loc=np.flatnonzero(srid[indices]==i); hits=indices[loc[positive[loc]]]
            # Aproxima contagem de suspeitas usando cooldown de 5 s; reinicia em cada ficheiro.
            last=-1000000; events=0
            for j in hits:
                sample=stream_rows[j][1]+WIN-1
                if sample-last>=500: events+=1; last=sample
            rec_results.append({'file':rec['path'].name,'label':rec['label'],'deteccao':bool(len(hits)), 'alertas_com_cooldown':events,'segundos':len(rec['samples'])/100})
        falls=[x for x in rec_results if x['label']=='fall']; negatives=[x for x in rec_results if x['label']!='fall']; seconds=sum(x['segundos'] for x in negatives)
        fold={'pessoa_teste':test_person,'treino_janelas':len(tr),'teste_janelas_fluxo':len(indices),
              'quedas_detetadas':sum(x['deteccao'] for x in falls),'quedas_total':len(falls),
              'negativas_com_alerta':sum(x['deteccao'] for x in negatives),'negativas_total':len(negatives),
              'alertas_negativos_cooldown':sum(x['alertas_com_cooldown'] for x in negatives), 'tempo_negativo_s':seconds,
              'alertas_negativos_por_hora':sum(x['alertas_com_cooldown'] for x in negatives)*3600/seconds if seconds else None,
              'por_gravacao':rec_results}
        report['folds'].append(fold)
    model=forest().fit(X,y)
    OUT.mkdir(parents=True,exist_ok=True)
    joblib.dump(model, OUT/'fall_model.joblib')
    subprocess.run([sys.executable,str(SOURCE/'export_model.py'),'--model',str(OUT/'fall_model.joblib'),'--out',str(OUT/'fall_model.h'),'--max-trees','60'],cwd=OUT,check=True)
    # Compara o header exportado e as features C++ com o sklearn em todas as janelas de fluxo.
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp); exe=tmp/'paridade.exe'; inp=tmp/'input.bin'; out=tmp/'output.bin'
        env=os.environ.copy(); env['PATH']=str(Path(args.compiler).resolve().parent)+os.pathsep+env['PATH']
        subprocess.run([args.compiler,'-std=c++17','-O2','-Wall','-Wextra','-Werror','-I'+str(SOURCE),'-I'+str(OUT),str(ROOT/'docs/audits/fall-model-2026-12-08/native_parity.cpp'),'-o',str(exe)],check=True,env=env)
        windows=np.asarray([r[3] for r in stream_rows]); np.concatenate([windows.reshape(len(windows),-1), SX],axis=1).astype('<f4').tofile(inp)
        subprocess.run([str(exe),str(inp),str(out)],check=True,env=env)
        actual=np.fromfile(out,dtype='<f4').reshape(-1,21); expected=model.predict_proba(SX.astype(np.float32))[:,1]
        report['parity']={'windows':len(actual),'feature_atol_1e-4_rtol_1e-5':bool(np.allclose(actual[:,:19],SX,atol=1e-4,rtol=1e-5)),
                          'max_feature_abs_error':float(np.max(np.abs(actual[:,:19]-SX))),
                          'max_probability_error_same_features':float(np.max(np.abs(actual[:,20]-expected))),
                          'max_probability_error_cpp_features':float(np.max(np.abs(actual[:,19]-expected))),
                          'threshold_disagreements':int(np.sum((actual[:,19]>=THRESHOLD)!=(expected>=THRESHOLD)))}
        if not report['parity']['feature_atol_1e-4_rtol_1e-5'] or report['parity']['max_probability_error_same_features'] > 1e-5 or report['parity']['threshold_disagreements']:
            raise RuntimeError('Falhou a paridade Python/C++')
    (OUT/'resultados.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k not in ('sources','folds')},indent=2,ensure_ascii=False))
    for fold in report['folds']:
        print(json.dumps({k:v for k,v in fold.items() if k!='por_gravacao'},ensure_ascii=False))
    print('Resultado:',OUT)

if __name__=='__main__': main()
