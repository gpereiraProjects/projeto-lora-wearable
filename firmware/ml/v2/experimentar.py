"""Experiencia offline, com splits por ficheiro e sem alterar modelo/firmware antigos."""
from __future__ import annotations
import argparse
import collections
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import numpy as np
import sklearn
import joblib
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import StratifiedGroupKFold

ROOT=Path(__file__).resolve().parents[3]
OLD=ROOT/'firmware/ml/datasets/v1'
NEW=ROOT/'firmware/ml/datasets/v2'
OUT=Path(__file__).resolve().parent/'resultado_limpo'
MODEL=ROOT/'firmware/ml/v1_legacy/resultado/fall_model.joblib'
ZERO=np.array([1644.127,1616.073,1736.710],dtype=np.float32)
SENS=np.array([320.862,323.142,318.080],dtype=np.float32)
CLASSES={'fall','table_rest','table_place','lie_down','wear_handle','sit_hard','daily_continuous','walk','run','jump','sit','bend','stairs-up','stairs-down','tap'}
PEOPLE={'P1','P2','P3'}
FISICA=['mag_mean','mag_std','mag_max','mag_min','mag_range','min_pre_peak','max_jerk','mean_jerk','cos_angle_start_end','cos_angle_pre_post','freefall_samples','impact_width','impact_energy','vec_std_total','pre_vec_std','post_vec_std','post_mag_mean']
THRESHOLDS=(0.50,0.60,0.70,0.80,0.90)
SEED=42
spec=importlib.util.spec_from_file_location('features_antigas',ROOT/'firmware/ml/v1_legacy/fall_detector.py')
fd=importlib.util.module_from_spec(spec); spec.loader.exec_module(fd)

def cosine(a,b):
    na=np.linalg.norm(a); nb=np.linalg.norm(b)
    if na < 1e-6 or nb < 1e-6: return np.float32(0)
    return np.float32(np.clip(np.dot(a,b)/(na*nb),-1,1))

def vecstd(a):
    return np.sqrt(np.var(a,axis=0,dtype=np.float32).sum(dtype=np.float32),dtype=np.float32)

def features_physical(w):
    """Intervalos inclusivos; cos=0 se norma de uma media <1e-6 g."""
    w=np.asarray(w,dtype=np.float32)
    if w.shape!=(200,3): raise ValueError('Esperadas 200 amostras XYZ')
    mag=np.sqrt(np.sum(w*w,axis=1,dtype=np.float32),dtype=np.float32)
    p=int(np.argmax(mag)); jerk=np.abs(np.diff(mag))*np.float32(100)
    pre=w[max(0,p-50):max(1,p-15)+1]
    post=w[min(198,p+25):min(199,p+75)+1]
    before=w[max(0,p-50):max(1,p-10)+1]
    after=w[min(199,p+25):]
    region=mag[max(0,p-15):min(199,p+15)+1]
    out=np.asarray([np.mean(mag,dtype=np.float32),np.std(mag,dtype=np.float32),mag[p],np.min(mag),mag[p]-np.min(mag),np.min(mag[:p+1]),np.max(jerk),np.mean(jerk,dtype=np.float32),
        cosine(np.mean(w[:40],axis=0,dtype=np.float32),np.mean(w[-40:],axis=0,dtype=np.float32)),
        cosine(np.mean(pre,axis=0,dtype=np.float32),np.mean(post,axis=0,dtype=np.float32)),
        np.count_nonzero(mag[max(0,p-40):p+1]<np.float32(.65)),np.count_nonzero(region>=np.float32(1.6)),np.mean((region-np.float32(1))**2,dtype=np.float32),
        vecstd(w),vecstd(before),vecstd(after),np.mean(mag[min(199,p+25):],dtype=np.float32)],dtype=np.float32)
    return out,p

def check_log(f, n):
    log=f.with_suffix('.log')
    if not log.exists(): raise ValueError(f'Sem log: {f}')
    import re
    text=log.read_text(encoding='utf-8-sig',errors='strict')
    end=re.search(r'^# fim (.*)$',text,re.M)
    if not end: raise ValueError(f'Sem resumo: {f}')
    fields=dict(re.findall(r'(\w+)=([^\s]+)',end.group(1)))
    if int(fields['amostras'])!=n or any(int(fields[k]) for k in ('slots_perdidos','linhas_descartadas','invalidas')): raise ValueError(f'Integridade falhou: {f}')
    return text,fields


def load_participant_aliases():
    """Private aliases allow neutral reports without renaming local recordings."""
    path = ROOT/'firmware/ml/datasets/participant_aliases.local.json'
    if not path.exists():
        return {}
    aliases = json.loads(path.read_text(encoding='utf-8'))
    if (not isinstance(aliases, dict) or
        any(not isinstance(key, str) or not key or value not in PEOPLE for key, value in aliases.items()) or
        any(aliases.get(code, code) != code for code in PEOPLE)):
        raise ValueError('Mapa local de participantes invalido')
    return aliases

def neutral_participant_text(text, aliases):
    import re
    for alias in sorted(aliases, key=len, reverse=True):
        pattern = r'(?<![A-Za-z\u00c0-\u024f])' + re.escape(alias) + r'(?![A-Za-z\u00c0-\u024f])'
        text = re.sub(pattern, lambda match: aliases[alias], text)
    return text

def load_records():
    aliases=load_participant_aliases()
    records=[]; excluded=[]
    for origin,directory in [('v1',OLD),('v2',NEW)]:
        files=sorted(directory.glob('*.csv'))
        if not files: raise RuntimeError(f'Sem dados em {directory}')
        for path in files:
            parts=path.stem.split('__')
            if len(parts)!=3: raise ValueError(f'Nome invalido: {path.name}')
            label,raw_person,_=parts
            person=aliases.get(raw_person,raw_person)
            public_name=neutral_participant_text(path.name,aliases)
            if label not in CLASSES or person not in PEOPLE: raise ValueError(f'Classe ou pessoa desconhecida: {path.name}')
            raw=np.genfromtxt(path,delimiter=',',names=True,encoding='utf-8-sig',dtype=None)
            if raw.shape==(): raw=np.array([raw],dtype=raw.dtype)
            n=len(raw); log,fw=check_log(path,n)
            if n<200:
                excluded.append({'file':public_name,'origin':origin,'samples':n,'reason':'menos de 200 amostras'});continue
            notes=''
            if origin=='v1':
                if raw.dtype.names!=('ax','ay','az') or 'calibracao=nominal zero_mV=1650.000,1650.000,1650.000 sens_mV_g=330.000,330.000,330.000' not in log: raise ValueError(f'Formato/calibracao v1 desconhecido: {path.name}')
                values=np.column_stack([raw[k] for k in ('ax','ay','az')]).astype(np.float32)
                values=(values*np.float32(330)+np.float32(1650)-ZERO)/SENS
                times=np.arange(n,dtype=np.int64)*10000
            else:
                expected=('t_us','seq','valid','mv_x','mv_y','mv_z','ax','ay','az')
                if raw.dtype.names!=expected: raise ValueError(f'Formato v2 desconhecido: {path.name}')
                meta=json.loads(path.with_suffix('.json').read_text(encoding='utf-8-sig'))
                notes=neutral_participant_text(meta.get('notas',''),aliases)
                cal=meta['calibracao']; loss=meta['perdas']
                if meta['classe']!=label or meta['pessoa']!=raw_person or not meta['completa'] or meta['avisos']: raise ValueError(f'Manifesto invalido: {path.name}')
                if cal['calibracao']!='medida' or not np.allclose(cal['zero_mV'],ZERO,atol=.001,rtol=0) or not np.allclose(cal['sens_mV_g'],SENS,atol=.001,rtol=0): raise ValueError(f'Calibracao v2 diferente: {path.name}')
                if any(loss.get(k)!=0 for k in ('lacunas_seq_antes_e_entre_linhas','lacunas_seq_finais','duplicados_seq','seq_fora_de_ordem','t_us_nao_crescente','valid_0_no_csv','valid_incoerente_com_mv','linhas_malformadas')): raise ValueError(f'Perdas v2: {path.name}')
                seq=np.asarray(raw['seq'],dtype=np.int64); times=np.asarray(raw['t_us'],dtype=np.int64)
                if not np.all(raw['valid']==1) or not np.all(np.diff(times)>0) or not np.all(np.diff(seq)==1): raise ValueError(f'Valid/timestamp/seq invalido: {path.name}')
                values=np.column_stack([raw[k] for k in ('ax','ay','az')]).astype(np.float32) # sem conversao
            if not np.isfinite(values).all(): raise ValueError(f'Nao finito: {path.name}')
            records.append(dict(name=public_name,origin=origin,label=label,person=person,notes=notes,values=values,times=times,
                                duration=float(fw['duracao_s']),sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    if len({r['name'] for r in records})!=len(records): raise ValueError('Ficheiros com nome repetido entre datasets')
    if len({r['sha256'] for r in records})!=len(records): raise ValueError('CSV identicos com nomes diferentes; resolver possivel leakage')
    return records,excluded

def get_windows(records):
    wins=[]
    for ri,r in enumerate(records):
        for start in range(0,len(r['values'])-199,25):
            w=r['values'][start:start+200]; legacy=np.asarray(fd.features(w),dtype=np.float32); physical,p=features_physical(w)
            wins.append((ri,start,int(r['times'][start+199]),legacy,physical,p))
    return wins

def candidate(win,variant):
    p=win[5];peak=win[3][2]
    return peak>=2 and (variant!='V2' or 25<=p<=145)

def fit_model(indices, records, wins, variant):
    selected=[]; negative_counts=collections.Counter()
    for i,w in enumerate(wins):
        if w[0] not in indices: continue
        label=records[w[0]]['label']
        if label=='fall' and not candidate(w,variant):continue
        if variant=='V2' and not candidate(w,variant):continue
        if label!='fall':
            # Cap deterministico por gravacao; amostragem uniformemente distribuida abaixo.
            negative_counts[w[0]]+=1
        selected.append(i)
    byrecord=collections.defaultdict(list)
    for i in selected: byrecord[wins[i][0]].append(i)
    chosen=[]
    for ri,idx in byrecord.items():
        if records[ri]['label']!='fall' and len(idx)>40:
            idx=[idx[x] for x in np.linspace(0,len(idx)-1,40,dtype=int)]
        chosen.extend(idx)
    if not chosen: raise ValueError('Sem janelas elegiveis')
    X=np.stack([wins[i][3 if variant=='V1' else 4] for i in chosen]);y=np.array([records[wins[i][0]]['label']=='fall' for i in chosen])
    if len(set(y))!=2: raise ValueError('Split sem ambas as classes')
    model=RandomForestClassifier(n_estimators=60,max_depth=10,min_samples_leaf=3,class_weight='balanced',random_state=SEED,n_jobs=-1)
    model.fit(X,y)
    return model,{'windows':len(chosen),'positive':int(y.sum()),'negative':int((~y).sum())}

def infer(model,indices,records,wins,variant):
    ids=[i for i,w in enumerate(wins) if w[0] in indices]
    if not ids:return {}
    X=np.stack([wins[i][3 if variant in ('baseline','V1') else 4] for i in ids])
    probs=model.predict_proba(X)[:,1]
    return {i:float(p) for i,p in zip(ids,probs)}

def evaluate(scores,indices,records,wins,variant,threshold,consecutive):
    byrecord=collections.defaultdict(list)
    for wi,score in scores.items():
        w=wins[wi]; byrecord[w[0]].append((wi,score))
    results=[]
    for ri in sorted(indices):
        rec=records[ri]; items=sorted(byrecord.get(ri,[]),key=lambda x:wins[x[0]][1]); positives=[]; alerts=[]; run=0;last=None;previous=None
        for wi,score in items:
            w=wins[wi]; flag=score>=threshold and candidate(w,variant)
            run=run+1 if flag and (previous is None or w[1]-previous==25) else (1 if flag else 0)
            if flag: positives.append((wi,score))
            if run>=consecutive and (last is None or w[2]-last>=5000000):
                last=w[2];alerts.append((wi,score));run=0
            previous=w[1]
        def detalhe(wi,score):
            w=wins[wi]; f=w[4]
            return {'peak_g':float(w[3][2]),'score':score,'peak_idx':w[5],
                    'window_start':w[1],'t_s':(w[2]-int(rec['times'][0]))/1e6,
                    'cos_angle_pre_post':float(f[9]),'freefall_samples':int(f[10]),
                    'impact_width':int(f[11]),'impact_energy':float(f[12]),
                    'passa_guarda':bool(candidate(w,variant))}
        if items:
            best_i,best_score=max(items,key=lambda q:q[1]); best=wins[best_i]
            best_info=detalhe(best_i,best_score)
            # Most relevant rejected/fp decision: first alert if exists, otherwise best candidate.
            candidates=[x for x in items if candidate(wins[x[0]],variant)]
            if not alerts and candidates:
                best_i,best_score=max(candidates,key=lambda q:q[1]);best=wins[best_i]
                best_info=detalhe(best_i,best_score)
            if alerts:
                best_i,best_score=alerts[0];best=wins[best_i]
                best_info=detalhe(best_i,best_score)
        else: best_info=None
        results.append({'file':rec['name'],'label':rec['label'],'person':rec['person'],'notes':rec.get('notes',''),'seconds':rec['duration'],
                        'windows':len(items),'positive_windows':len(positives),'alerts':len(alerts),'detected':bool(alerts),
                        'scores':[s for _,s in items] if rec['label']=='table_rest' else [],'detail':best_info,
                        'alert_details':[detalhe(wi,score) for wi,score in alerts]})
    return results

def aggregate(res):
    by=collections.defaultdict(lambda:{'files':0,'seconds':0.,'alerts':0,'detected_files':0,'scores':[]})
    for r in res:
        g=by[r['label']];g['files']+=1;g['seconds']+=r['seconds'];g['alerts']+=r['alerts'];g['detected_files']+=int(r['detected']);g['scores']+=r['scores']
    for g in by.values():
        arr=g.pop('scores');g['score_median']=float(np.median(arr)) if arr else None;g['score_max']=float(np.max(arr)) if arr else None
    neg=[r for r in res if r['label']!='fall']; seconds=sum(r['seconds'] for r in neg);alerts=sum(r['alerts'] for r in neg)
    return {'classes':dict(by),'negative_seconds':seconds,'negative_alerts':alerts,'false_alerts_per_hour':alerts*3600/seconds if seconds else None,
            'fall_subtypes':{kind:{'files':sum(r['label']=='fall' and ('amortecida' in r['notes'].lower())==soft for r in res),
                        'detected':sum(r['label']=='fall' and ('amortecida' in r['notes'].lower())==soft and r['detected'] for r in res)}
                        for kind,soft in [('normal',False),('amortecida',True)]},
            'missed_falls':[{'file':r['file'],'notes':r['notes'],**(r['detail'] or {})} for r in res if r['label']=='fall' and not r['detected']],
            'false_positives':[{'file':r['file'],'class':r['label'],'alerts':r['alerts'],'alert_details':r['alert_details'],**(r['detail'] or {})} for r in res if r['label']!='fall' and r['alerts']]}

def select_threshold(train_ids,records,wins,variant,consecutive):
    # Balanced event-level error: miss rate + negative-record false-alarm rate.
    # Only training recordings participate; all windows from one file stay together.
    ids=sorted(train_ids); y=np.array([int(records[i]['label']=='fall') for i in ids]);groups=np.array(ids)
    if min(np.bincount(y))<3: raise ValueError('Faltam gravacoes de cada classe para CV interna')
    cv=StratifiedGroupKFold(n_splits=3,shuffle=True,random_state=SEED); collected=[]
    for it,iv in cv.split(np.zeros((len(ids),1)),y,groups):
        a=set(groups[it].tolist()); b=set(groups[iv].tolist()); assert not a&b
        model,_=fit_model(a,records,wins,variant); collected.append((b,infer(model,b,records,wins,variant)))
    candidates=[]
    for t in THRESHOLDS:
        rr=[]
        for b,scores in collected:rr.extend(evaluate(scores,b,records,wins,variant,t,consecutive))
        pos=[r for r in rr if r['label']=='fall']; neg=[r for r in rr if r['label']!='fall']
        miss=sum(not r['detected'] for r in pos)/len(pos); fp=sum(r['detected'] for r in neg)/len(neg)
        candidates.append({'threshold':t,'miss_rate':miss,'negative_file_fp_rate':fp,'objective':miss+fp})
    best=min(candidates,key=lambda x:(x['objective'],-x['threshold']))
    return best['threshold'],candidates

def verificar_diario(records):
    daily=[r for r in records if r['label']=='daily_continuous']
    if len(daily)!=1: raise ValueError('Esperada exatamente uma gravacao daily_continuous')
    values=daily[0]['values']; bad=[]; run=0; longest=0; count=0
    for i in range(0,len(values)-49,50):
        w=values[i:i+50]; sd=vecstd(w)
        if sd < .08:
            count+=1; norm=float(np.median(np.linalg.norm(w,axis=1)))
            if not .88 <= norm <= 1.12:
                bad.append({'t_s':i/100,'norm':norm}); run+=1;longest=max(longest,run)
            else:run=0
        else:run=0
    if not count or longest>=2:raise ValueError('Diario sem repouso ou com desvio persistente >=1s')
    return {'file':daily[0]['name'],'stationary_windows':count,'outside':bad,'longest_consecutive':longest,'gate':'nao vazio e desvio contiguo < 1s'}

def main():
    records,excluded=load_records();health=verificar_diario(records);wins=get_windows(records); baseline=joblib.load(MODEL)
    ids=set(range(len(records))); daily={i for i in ids if records[i]['label']=='daily_continuous'}; episode=ids-daily
    rng=np.random.default_rng(SEED); holdout=set()
    for label in sorted(CLASSES-{'daily_continuous'}):
        arr=sorted(i for i in episode if records[i]['person']=='P3' and records[i]['label']==label)
        if arr:
            n=max(1,int(round(len(arr)*.3)));holdout.update(int(x) for x in rng.choice(arr,size=n,replace=False))
    train=episode-holdout
    assert not train&holdout and not train&daily and not holdout&daily
    report={'seed':SEED,'versions':{'numpy':np.__version__,'sklearn':sklearn.__version__},'inputs':{'records':len(records),'excluded':excluded,'sha256':{r['name']:r['sha256'] for r in records},'baseline_sha256':hashlib.sha256(MODEL.read_bytes()).hexdigest()},
        'protocol':{'split':'P3 30% por classe e ficheiro; daily fora treino','seed':SEED,'inner_cv':'StratifiedGroupKFold 3 por gravação','objective':'minimizar taxa de quedas por ficheiro falhadas + proporção de ficheiros negativos com alerta; empate maior limiar','grid':THRESHOLDS,'candidate':'pico>=2g; V2 adicional 25<=indice<=145','labels':'todas as janelas candidatas fall positivas, sem anotacao temporal; negativas por ficheiro','negative_cap':'maximo 40 janelas por gravação distribuidas uniformemente; class_weight balanced','rf':'60 arvores, max_depth=10, min_samples_leaf=3, random_state=42','cooldown':'5s por ficheiro, reiniciar contador de janelas positivas apos alerta','intervals':'fechados e inclusivos; media quase nula (<1e-6 g) -> cos=0','daily_excluded_all_training':True},
        'daily_health':health,'holdout_files':[records[i]['name'] for i in sorted(holdout)],'training_files':[records[i]['name'] for i in sorted(train)],'daily_files':[records[i]['name'] for i in sorted(daily)],'holdout':{},'daily':{},'lopo':{},'feature_importance':{}}
    trained={}; chosen={}
    for variant in ('V1','V2'):
        trained[variant],fitstats=fit_model(train,records,wins,variant); chosen[variant]={}; report['feature_importance'][variant]={'fit':fitstats}
        if variant=='V2': report['feature_importance'][variant]['ranked']=[{'feature':FISICA[i],'importance':float(trained[variant].feature_importances_[i])} for i in np.argsort(trained[variant].feature_importances_)[::-1]]
        for c in (1,2):
            th,cv=select_threshold(train,records,wins,variant,c);chosen[variant][c]=th;report['feature_importance'][variant][f'cv_{c}']={'threshold':th,'grid':cv}
    for variant in ('baseline','V1','V2'):
        model=baseline if variant=='baseline' else trained[variant]
        for name,subset in [('holdout',holdout),('daily',daily)]:
            scores=infer(model,subset,records,wins,variant)
            for c in (1,2):
                th=.8 if variant=='baseline' else chosen[variant][c]; report[name][f'{variant}_{c}']={'threshold':th,**aggregate(evaluate(scores,subset,records,wins,variant,th,c))}
    for person in sorted(PEOPLE):
        # Ficheiros reservados nunca entram no treino; P3 e avaliado nos 18.
        # Os ficheiros P3 do holdout sao tambem teste LOPO, nao testes independentes entre si.
        trainp={i for i in train if records[i]['person']!=person};testp={i for i in episode if records[i]['person']==person}
        assert not trainp&testp and not trainp&(holdout|daily) and not testp&daily
        if not trainp or not testp:raise ValueError('LOPO sem grupos')
        report['lopo'][person]={}
        for variant in ('baseline','V1','V2'):
            # Baseline is frozen and previously trained on P1+P2: not OOS for them.
            model=baseline if variant=='baseline' else fit_model(trainp,records,wins,variant)[0]
            scores=infer(model,testp,records,wins,variant)
            for c in (1,2):
                th=.8 if variant=='baseline' else select_threshold(trainp,records,wins,variant,c)[0]
                report['lopo'][person][f'{variant}_{c}']={'threshold':th,**aggregate(evaluate(scores,testp,records,wins,variant,th,c))}
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'resultados.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    # Os modelos experimentais permanecem isolados e nunca substituem o joblib atual.
    joblib.dump(trained['V1'],OUT/'v1_retreinado.joblib'); joblib.dump(trained['V2'],OUT/'v2_fisica.joblib')
    print('RESULTADO',OUT/'resultados.json','registos',len(records),'excluidos',len(excluded),'janelas',len(wins),flush=True)

if __name__=='__main__':main()
