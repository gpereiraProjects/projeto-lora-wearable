"""Treina/exporta candidato V2.1a em pasta isolada; nao instala no wearable."""
import json, hashlib, subprocess, sys
from pathlib import Path
import joblib
import numpy as np
import sklearn
import experimentar as base
import experimentar_v21 as v
OUT=Path(__file__).resolve().parent/'resultado_v21_producao'

def lit(x):
 s=format(float(np.float32(x)),'.9g')
 if '.' not in s and 'e' not in s: s+='.0'
 return s+'f'

def main():
 records,excluded=base.load_records();health=base.verificar_diario(records); daily={i for i,r in enumerate(records) if r['label']=='daily_continuous'};train=set(range(len(records)))-daily
 assert len(daily)==1 and len(train)==198
 wins=v.windows(records,200);cv=v.select(train,records,wins,200,False,False);model=v.fit(train,records,wins,200,False)
 OUT.mkdir(exist_ok=True);joblib.dump(model,OUT/'v21a.joblib')
 nodes=[]; offsets=[];pindex=list(model.classes_).index(True)
 for est in model.estimators_:
  tree=est.tree_;offsets.append(len(nodes))
  if tree.node_count>=32767:raise ValueError('Arvore demasiado grande')
  for i in range(tree.node_count):
   if tree.children_left[i]<0:
    vals=tree.value[i,0];nodes.append((-1,0,0,float(vals[pindex]/vals.sum())))
   else:
    threshold=tree.threshold[i];f=np.float32(threshold)
    if float(f)>threshold:f=np.nextafter(f,np.float32(-np.inf))
    nodes.append((int(tree.feature[i]),int(tree.children_left[i]),int(tree.children_right[i]),float(f)))
 out=['// Gerado por treinar_exportar_v21a.py; nao editar.','#pragma once','#include <stdint.h>','#define N_TREES 60',f"#define FALL_MODEL_THRESHOLD {lit(cv['threshold'])}",'struct FallNode { int8_t feat; int16_t left; int16_t right; float thr; };',f"static const uint32_t TREE_OFFSET[N_TREES] = {{{','.join(map(str,offsets))}}};",'static const FallNode FALL_NODES[] = {']
 for feat,left,right,threshold in nodes:out.append(f'  {{{feat},{left},{right},{lit(threshold)}}},')
 out += ['};','static inline float fallPredict(const float *f) {','  float sum=0;','  for (int t=0;t<N_TREES;++t) {','    const FallNode* b=&FALL_NODES[TREE_OFFSET[t]]; int n=0;','    while (b[n].feat>=0) n=(f[b[n].feat]<=b[n].thr)?b[n].left:b[n].right;','    sum+=b[n].thr;','  }','  return sum/N_TREES;','}']
 header=OUT/'fall_model.h';header.write_text('\n'.join(out)+'\n',encoding='utf-8',newline='\n')
 scores=v.infer(model,daily,wins); sanity=base.aggregate(v.evaluate(scores,daily,records,wins,200,cv['threshold']))
 meta={'variant':'V2.1a','records':len(records),'training_records':len(train),'daily_records':[records[i]['name'] for i in daily],'excluded':excluded,'hashes':{r['name']:r['sha256'] for r in records},'numpy':np.__version__,'sklearn':sklearn.__version__,'cv':cv,'features':v.NAMES,'guard':'55<=peak_idx<=140, peak_g>=2','step':25,'consecutive':2,'tree_count':len(model.estimators_),'node_count':len(nodes),'model_header_sha256':hashlib.sha256(header.read_bytes()).hexdigest(),'joblib_sha256':hashlib.sha256((OUT/'v21a.joblib').read_bytes()).hexdigest(),'model_data_estimate_bytes':len(nodes)*12+len(offsets)*4,'daily_sanity':sanity,'daily_health':health}
 (OUT/'metadados.json').write_text(json.dumps(meta,indent=2,ensure_ascii=False),encoding='utf-8')
 print('CANDIDATO',len(nodes),'nos limiar',cv['threshold'],'SHA256',meta['model_header_sha256'],'diario',sanity['negative_alerts'])
if __name__=='__main__':main()
