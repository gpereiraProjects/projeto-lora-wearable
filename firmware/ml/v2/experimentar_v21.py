"""V2.1 offline: splits e isolamento iguais ao benchmark limpo; nunca escreve modelos de producao."""
from pathlib import Path
import collections, json
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import StratifiedGroupKFold
import experimentar as base

OUT=Path(__file__).resolve().parent/'resultado_v21'
NAMES=['mag_mean','mag_std','mag_max','mag_min','mag_range','min_pre_peak','max_jerk','mean_jerk','cos_angle_static','pre_static_norm','post_static_norm','freefall_samples','impact_width','impact_energy','vec_std_total','pre_vec_std','post_vec_std','post_mag_mean']

def features(w):
    w=np.asarray(w,dtype=np.float32); n=len(w)
    if w.shape not in ((200,3),(300,3)): raise ValueError('Esperadas 200 ou 300 amostras XYZ')
    mag=np.sqrt(np.sum(w*w,axis=1,dtype=np.float32),dtype=np.float32); p=int(np.argmax(mag)); jerk=np.abs(np.diff(mag))*np.float32(100)
    pre=np.mean(w[:35],axis=0,dtype=np.float32);post=np.mean(w[-35:],axis=0,dtype=np.float32)
    region=mag[max(0,p-15):min(n-1,p+15)+1]; before=w[max(0,p-50):max(1,p-10)+1]; after=w[min(n-1,p+25):]
    f=np.asarray([np.mean(mag,dtype=np.float32),np.std(mag,dtype=np.float32),mag[p],np.min(mag),mag[p]-np.min(mag),np.min(mag[:p+1]),np.max(jerk),np.mean(jerk,dtype=np.float32),base.cosine(pre,post),np.linalg.norm(pre),np.linalg.norm(post),np.count_nonzero(mag[max(0,p-40):p+1]<np.float32(.65)),np.count_nonzero(region>=np.float32(1.6)),np.mean((region-np.float32(1))**2,dtype=np.float32),base.vecstd(w),base.vecstd(before),base.vecstd(after),np.mean(mag[min(n-1,p+25):],dtype=np.float32)],dtype=np.float32)
    return f,p

def windows(records,n):
    wins=[]
    for ri,r in enumerate(records):
        for start in range(0,len(r['values'])-n+1,25):
            f,p=features(r['values'][start:start+n]); wins.append((ri,start,int(r['times'][start+n-1]),f,p))
    return wins

def candidate(w,n): return w[3][2]>=2 and ((55<=w[4]<=140) if n==200 else (80<=w[4]<=200))

def fit(ids,records,wins,n,regular):
    grouped=collections.defaultdict(list)
    for i,w in enumerate(wins):
        if w[0] in ids and candidate(w,n):grouped[w[0]].append(i)
    selected=[]
    for ri,idx in grouped.items():
        if records[ri]['label']!='fall' and len(idx)>40: idx=[idx[x] for x in np.linspace(0,len(idx)-1,40,dtype=int)]
        selected.extend(idx)
    X=np.stack([wins[i][3] for i in selected]);y=np.array([records[wins[i][0]]['label']=='fall' for i in selected])
    if len(set(y))!=2:raise ValueError('Split sem as duas classes')
    model=RandomForestClassifier(n_estimators=60,max_depth=10,min_samples_leaf=3,max_features=3 if regular else 'sqrt',class_weight='balanced',random_state=42,n_jobs=-1)
    model.fit(X,y);return model

def infer(model,ids,wins):
    i=[j for j,w in enumerate(wins) if w[0] in ids]
    return dict(zip(i,model.predict_proba(np.stack([wins[j][3] for j in i]))[:,1].tolist())) if i else {}

def evaluate(scores,ids,records,wins,n,th):
    by=collections.defaultdict(list)
    for wi,score in scores.items():by[wins[wi][0]].append((wi,score))
    res=[]
    for ri in sorted(ids):
        rec=records[ri]; items=sorted(by.get(ri,[]),key=lambda q:wins[q[0]][1]); run=0;last=None;prev=None;alerts=[]
        # A regra exige duas janelas: menos que isso nao constitui teste valido.
        if len(items)<2: continue
        for wi,score in items:
            w=wins[wi]; flag=score>=th and candidate(w,n);run=run+1 if flag and (prev is None or w[1]-prev==25) else (1 if flag else 0)
            if run>=2 and (last is None or w[2]-last>=5000000):
                last=w[2];alerts.append({'t_s':(w[2]-int(rec['times'][0]))/1e6,'score':float(score),'peak_g':float(w[3][2]),'peak_idx':w[4],'cos_angle_static':float(w[3][8])});run=0
            prev=w[1]
        res.append({'file':rec['name'],'label':rec['label'],'person':rec['person'],'notes':rec['notes'],'seconds':rec['duration'],'detected':bool(alerts),'alerts':len(alerts),'alert_details':alerts,'detail':alerts[0] if alerts else None,'scores':[]})
    return res

def select(ids,records,wins,n,regular,priority):
    ids=sorted(ids); y=np.array([int(records[i]['label']=='fall') for i in ids]);groups=np.array(ids)
    cv=StratifiedGroupKFold(n_splits=3,shuffle=True,random_state=42);collect=[]
    for a,b in cv.split(np.zeros((len(ids),1)),y,groups):
        train=set(groups[a].tolist());test=set(groups[b].tolist());assert not train&test
        model=fit(train,records,wins,n,regular)
        collect.append((test,infer(model,test,wins)))
    grid=[]
    for threshold in base.THRESHOLDS:
        rr=[]
        for test,scores in collect:rr.extend(evaluate(scores,test,records,wins,n,threshold))
        pos=[r for r in rr if r['label']=='fall'];normal=[r for r in pos if 'amortecida' not in r['notes'].lower()];neg=[r for r in rr if r['label']!='fall']
        miss=sum(not r['detected'] for r in pos)/len(pos); fp=sum(r['detected'] for r in neg)/len(neg);recall=sum(r['detected'] for r in normal)/len(normal)
        grid.append({'threshold':threshold,'miss_rate':miss,'negative_file_fp_rate':fp,'normal_recall':recall,'objective':miss+fp})
    if priority:
        feasible=[r for r in grid if r['normal_recall']>=.9]; pool=feasible or grid
        best=min(pool,key=lambda r:(r['negative_file_fp_rate'], -r['normal_recall'], r['miss_rate'], -r['threshold'])) if feasible else min(pool,key=lambda r:(-r['normal_recall'],r['negative_file_fp_rate'],r['miss_rate'],-r['threshold']))
    else:best=min(grid,key=lambda r:(r['objective'],-r['threshold']))
    return {'threshold':best['threshold'],'grid':grid,'constraint_met':best['normal_recall']>=.9}

def main():
    records,excluded=base.load_records();health=base.verificar_diario(records); old=json.loads((base.OUT/'resultados.json').read_text(encoding='utf-8'))
    assert {r['name']:r['sha256'] for r in records}==old['inputs']['sha256'], 'Dados mudaram desde o benchmark limpo'
    lookup={r['name']:i for i,r in enumerate(records)};train={lookup[x] for x in old['training_files']};hold={lookup[x] for x in old['holdout_files']};daily={lookup[x] for x in old['daily_files']};episode=train|hold
    assert not train&hold and not train&daily and not hold&daily
    wins={n:windows(records,n) for n in (200,300)}
    results={'versions':{'numpy':np.__version__,'sklearn':sklearn.__version__},'split_source':'resultado_limpo/resultados.json','excluded':excluded,'daily_health':health,'variants':{},'selection':'a vs b decidido apenas pela CV interna no conjunto de treino; c reutiliza essa janela em todos os splits','note':'min_samples_leaf=3; max_features de referencia sqrt(18) arredonda para 4; V2.1c usa 3; sem calibracao de probabilidade',
        'window_coverage':{str(n):{'sem_janelas':[r['name'] for r in records if len(r['values'])<n],'apenas_uma_janela':[r['name'] for r in records if n<=len(r['values'])<n+25]} for n in (200,300)}}
    selects={n:select(train,records,wins[n],n,False,False) for n in (200,300)}
    # Compare as escolhas exclusivamente nas mesmas gravacoes de treino, sem inspecionar holdout/diario.
    bestn=min((200,300),key=lambda n:(min(x['objective'] for x in selects[n]['grid']),n));results['selected_window']=bestn;results['internal_window_selection']={str(n):selects[n] for n in (200,300)}
    for name,n,regular,priority in [('V2.1a',200,False,False),('V2.1b',300,False,False),('V2.1c',bestn,True,True)]:
        print('VARIANTE',name,'janela',n,flush=True);w=wins[n]; cv=selects[n] if not priority else select(train,records,w,n,regular,priority);model=fit(train,records,w,n,regular)
        result={'window':n,'cv':cv,'holdout':base.aggregate(evaluate(infer(model,hold,w),hold,records,w,n,cv['threshold'])),'daily':base.aggregate(evaluate(infer(model,daily,w),daily,records,w,n,cv['threshold'])),'importance':[{'feature':NAMES[i],'importance':float(model.feature_importances_[i])} for i in np.argsort(model.feature_importances_)[::-1]],'lopo':{}}
        for person in sorted(base.PEOPLE):
            tr={i for i in train if records[i]['person']!=person};ts={i for i in episode if records[i]['person']==person};assert not tr&ts and not tr&(hold|daily)
            nperson=n
            if priority:
                # Escolher janela sem utilizar quaisquer dados da pessoa avaliada.
                options={size:select(tr,records,wins[size],size,False,False) for size in (200,300)}
                nperson=min((200,300),key=lambda size:(min(x['objective'] for x in options[size]['grid']),size))
            wp=wins[nperson];cvp=select(tr,records,wp,nperson,regular,priority);mp=fit(tr,records,wp,nperson,regular)
            result['lopo'][person]={'window':nperson,'cv':cvp,**base.aggregate(evaluate(infer(mp,ts,wp),ts,records,wp,nperson,cvp['threshold']))}
        results['variants'][name]=result
    OUT.mkdir(exist_ok=True);(OUT/'resultados.json').write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8');print('RESULTADO',OUT/'resultados.json',flush=True)
if __name__=='__main__':main()
