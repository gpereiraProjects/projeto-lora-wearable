import { randomUUID } from 'node:crypto';
import { SitlControl } from './sitlControl.js';
import { distanceM, validPoint } from './droneDispatch.js';
export class MissionExecution {
  current=null;control=null;locked=false;returnRequested=false;rtlSent=false;task=null;
  constructor({drone,missions,revalidate,enabled=false,onUpdate=async()=>{},history=()=>[],controlFactory=()=>new SitlControl(),clock=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
    Object.assign(this,{drone,missions,revalidate,enabled,onUpdate,history,controlFactory,clock,pause});
  }
  snapshot(missionId){
    const execution=!missionId?(this.current??this.history()[0]??null):this.current?.missionId===missionId?this.current:this.history().find(e=>e.missionId===missionId)??null;
    return structuredClone({enabled:this.enabled,execution,activeMissionId:this.locked?this.current?.missionId:null,telemetry:this.drone.snapshot()});
  }
  log(phase,detail){
    if(!this.current)return;
    Object.assign(this.current,{phase,updatedAt:this.clock()});
    this.current.events.push({at:this.clock(),phase,detail});
    this.current.events=this.current.events.slice(-100);
    this.current.reachedDestination=this.current.events.some(e=>e.phase==='arrived');
    if(['completed','failed','connection_lost','manual_intervention'].includes(phase))this.current.endedAt=this.clock();
    const record=structuredClone(this.current);
    void this.onUpdate(record).catch(e=>{console.error('Não foi possível guardar o histórico da missão:',e.message);});
    const m=this.missions.missions.get(this.current.missionId);if(m)m.execution={id:this.current.id,phase,updatedAt:this.current.updatedAt};
  }
  telemetry(){
    const s=this.drone.snapshot(),now=this.clock();
    if(!s.connected||!s.positionFresh||!s.gpsFresh||s.gps?.fixType<3||!s.heartbeat||now-s.heartbeat.receivedAt>5000||!validPoint(s.position)||!Number.isFinite(s.position.relativeAltitudeM)||now-s.position.receivedAt>5000) {
      const e=new Error('Telemetria perdida: sem retoma automática; o failsafe do SITL assume o regresso/aterragem');e.code='LINK_LOST';throw e;
    }
    if(this.locked&&this.control?.closed){const e=new Error('Canal de comandos perdido; verificar o failsafe no Mission Planner');e.code='LINK_LOST';throw e;}
    return s;
  }
  preflight(m){
    if(!m||m.status!=='approved_for_simulation'||m.expiresAt<=this.clock()||m.executedAt)throw new Error('Missão não aprovada, expirada ou já iniciada');
    const s=this.telemetry();
    if(!m.incidentId)throw new Error('Nesta etapa, a execução exige uma missão ligada a um alerta');
    if(!validPoint(m.destination)||m.destination.relativeAltitudeM<2||m.destination.relativeAltitudeM>50)throw new Error('Destino inválido');
    if(s.endpoint!=='tcp://127.0.0.1:5760'||!s.simulationOnly||!s.readOnly)throw new Error('Execução exige telemetria TCP direta do SITL local na porta 5760');
    if(s.heartbeat.armed||s.position.relativeAltitudeM>0.7||s.gps?.fixType<3||s.heartbeat.vehicleType!==2)throw new Error('SITL deve ser um multicóptero desarmado no solo, com GPS 3D');
    if(!s.battery||this.clock()-s.battery.receivedAt>5000||!Number.isFinite(s.battery.remainingPercent)||s.battery.remainingPercent<30)throw new Error('Bateria recente de pelo menos 30% obrigatória');
    if(distanceM(s.position,m.destination)>500)throw new Error('Destino fora dos 500 m simulados');
    return s;
  }
  async start(id,confirmation,operator){
    if(!this.enabled)throw new Error('Execução SITL desativada na configuração');
    if(this.locked)throw new Error('Já existe uma execução ativa');
    if(confirmation!==`EXECUTAR SIMULADOR ${id}`)throw new Error('Confirmação explícita de execução obrigatória');
    const m=this.missions.missions.get(id);
    this.preflight(m);
    this.locked=true;this.returnRequested=false;this.rtlSent=false;
    this.current={id:randomUUID(),missionId:id,incidentId:m.incidentId,operator:operator.id,startedAt:this.clock(),phase:'checking',events:[],destination:structuredClone(m.destination),home:structuredClone(this.drone.snapshot().position),returnRequested:false,error:null};
    this.log('checking','A verificar processo, ligação local e failsafe do SITL');
    try{
      this.control=this.controlFactory();
      this.control.beforeCommand=command=>{
        const s=this.telemetry();
        if(this.returnRequested&&[176,400,22,86].includes(command)){const e=new Error('Regresso solicitado antes do próximo comando');e.code='RETURN';throw e;}
        if(([400,22,86].includes(command)&&s.heartbeat.customMode!==4)||(command===20&&![4,6,9].includes(s.heartbeat.customMode))){const e=new Error('Modo alterado externamente antes do comando; controlo entregue ao operador');e.code='MANUAL';throw e;}
        if(command===400&&s.heartbeat.armed)throw new Error('O SITL já está armado; comando de armamento não repetido');
      };
      await this.control.open();
      await this.revalidate(m);this.preflight(m);
      if(this.returnRequested){this.log('completed','Preparação cancelada no solo, sem comandos de armamento');this.control.close();this.locked=false;return this.snapshot();}
      // Consume approval before the first flight command. A failed or uncertain command cannot be retried by repeating the API request.
      m.executedAt=this.clock();m.executedBy=operator.id;
      this.task=this.run(m);return this.snapshot();
    }catch(e){this.current.error=e.message;this.log('failed',e.message);this.control?.close();this.locked=false;throw e;}
  }
  async waitUntil(predicate,timeoutMs,{modes=null,allowEarlyReturn=true}={}){
    const deadline=this.clock()+timeoutMs;let stable=0;
    while(this.clock()<deadline){
      const s=this.telemetry();
      if(allowEarlyReturn&&this.returnRequested){const e=new Error('Regresso solicitado pelo operador');e.code='RETURN';throw e;}
      if(modes&&!modes.includes(s.heartbeat.customMode)){const e=new Error('Modo de voo alterado externamente; controlo entregue ao operador');e.code='MANUAL';throw e;}
      if(s.battery?.remainingPercent>=0&&s.battery.remainingPercent<20&&allowEarlyReturn){const e=new Error('Bateria baixa: regresso antecipado');e.code='RETURN';throw e;}
      if(predicate(s)){stable++;if(stable>=3)return s;}else stable=0;
      await this.pause(500);
    }
    throw new Error('Tempo limite excedido nesta fase da missão');
  }
  async returnHome(){
    if(!this.rtlSent){this.telemetry();this.rtlSent=true;this.log('returning','A pedir regresso ao ponto de descolagem e aterragem');await this.control.command(20);}
    await this.waitUntil(s=>[6,9].includes(s.heartbeat.customMode),10000,{allowEarlyReturn:false});
    let landed=false;
    await this.waitUntil(s=>{
      if(s.position.relativeAltitudeM<1&&!landed){landed=true;this.log('landing','A confirmar aterragem e desarmamento pelo SITL');}
      return !s.heartbeat.armed&&s.position.relativeAltitudeM<0.7&&distanceM(s.position,this.current.home)<=8;
    },180000,{modes:[6,9],allowEarlyReturn:false});
    this.log('completed','Regresso, aterragem e desarmamento confirmados pela telemetria');
  }
  async run(m){
    try{
      this.log('guided','A selecionar modo GUIDED');await this.control.command(176,[1,4]);
      await this.waitUntil(s=>s.heartbeat.customMode===4,8000);
      this.log('arming','A armar exclusivamente o SITL');await this.control.command(400,[1]);
      await this.waitUntil(s=>s.heartbeat.armed,10000,{modes:[4]});
      if(this.returnRequested){await this.returnHome();return;}
      this.log('taking_off',`A descolar até ${m.destination.relativeAltitudeM} m relativos`);await this.control.command(22,[0,0,0,0,0,0,m.destination.relativeAltitudeM]);
      await this.waitUntil(s=>s.position.relativeAltitudeM>=m.destination.relativeAltitudeM-1,60000,{modes:[4]});
      this.log('outbound','A deslocar até ao destino GPS aprovado');await this.control.goTo(m.destination);
      await this.waitUntil(s=>distanceM(s.position,m.destination)<=3&&Math.abs(s.position.relativeAltitudeM-m.destination.relativeAltitudeM)<=2,120000,{modes:[4]});
      this.log('arrived','Chegada ao destino confirmada; a iniciar regresso');
      await this.returnHome();
    }catch(e){
      if(e.code==='LINK_LOST'){this.current.error=e.message;this.log('connection_lost',e.message);}
      else if(e.code==='MANUAL'){this.current.error=e.message;this.log('manual_intervention',e.message);}
      else{
        this.current.error=e.code==='RETURN'?null:e.message;
        this.log('interrupted',e.message);
        try{const s=this.telemetry();if(s.heartbeat.armed)await this.returnHome();else this.log('failed',e.message);}
        catch(returnError){this.current.error=`${e.message}. ${returnError.message}`;this.log(returnError.code==='LINK_LOST'?'connection_lost':'failed',this.current.error);}
      }
    }finally{this.control?.close();this.locked=false;}
  }
  requestReturn(id,confirmation,operator){
    if(!this.locked||this.current?.missionId!==id)throw new Error('Não existe execução ativa desta missão');
    if(confirmation!==`REGRESSAR SIMULADOR ${id}`)throw new Error('Confirmação de regresso obrigatória');
    this.returnRequested=true;this.current.returnRequested=true;this.current.returnRequestedBy=operator.id;
    this.current.events.push({at:this.clock(),phase:this.current.phase,detail:'Operador pediu regresso antecipado'});return this.snapshot();
  }
  close(){this.control?.close();}
}
export function mountExecutionRoutes(app,runner,user){
  app.get('/api/drone/execution',(q,r)=>r.json(runner.snapshot(typeof q.query.missionId==='string'?q.query.missionId:undefined)));
  app.post('/api/drone/missions/:id/execute',async(q,r)=>{
    if(!runner.enabled){r.status(501).json({error:'Execução SITL desativada na configuração'});return;}
    r.status(202).json(await runner.start(q.params.id,q.body?.confirmation,user(q)));
  });
  app.post('/api/drone/missions/:id/return',(q,r)=>r.status(202).json(runner.requestReturn(q.params.id,q.body?.confirmation,user(q))));
}
