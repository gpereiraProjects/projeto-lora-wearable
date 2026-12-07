import {useState} from 'react';
import {api} from './client.js';
export function NearbyDroneTest({ready}) {
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(false);
  async function create(){
    if(!confirmed||busy||!ready)return;
    setBusy(true);setError('');setCreated(false);
    try{await api('simulator/drone-nearby-alert',{confirmTest:true});setCreated(true);setConfirmed(false);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <div className="drone-mission-body lg-drone-test"><details><summary>Testar aprovação com técnico perto do drone</summary><div className="dispatch-review">
    <strong>Cenário fictício · apenas SITL</strong><p>Cria um técnico de teste a cerca de 100 metros do drone e um alerta SOS. A meteorologia deste alerta será fictícia e favorável durante 5 minutos. As condições reais dos restantes alertas não são alteradas.</p>
    <label className="dispatch-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>Confirmo que quero criar um alerta com GPS e meteorologia fictícios para testar a aprovação simulada.</label>
    <button disabled={!ready||!confirmed||busy} onClick={create}>{busy?'A criar cenário…':'Criar alerta de teste a 100 m'}</button>
    {!ready&&<p className="orange">Liga o SITL e aguarda GPS válido para criar o cenário.</p>}
    {error&&<p className="orange" role="alert">{error}</p>}
    {created&&<p role="status">Alerta criado. Abre o aviso ou a página Alertas, prepara o envio simulado e confirma a aprovação. O drone não inicia voo.</p>}
  </div></details></div>;
}
