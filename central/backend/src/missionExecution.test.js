import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MissionExecution} from './missionExecution.js';
import {SitlControl,encodeMavlink} from './sitlControl.js';
import {MavlinkReader} from './drone.js';

function fixture({failure=null}={}){
  let now=10000,runner;
  const home={latitude:40,longitude:-8,relativeAltitudeM:0};
  const state={enabled:true,connected:true,readOnly:true,simulationOnly:true,endpoint:'tcp://127.0.0.1:5760',positionFresh:true,gpsFresh:true,
    heartbeat:{armed:false,customMode:0,vehicleType:2},position:{...home},gps:{fixType:3},battery:{remainingPercent:100}};
  const drone={snapshot:()=>{for(const key of ['heartbeat','position','gps','battery'])state[key].receivedAt=now;return structuredClone(state);}};
  const m={id:'mission-test',incidentId:'alert-test',status:'approved_for_simulation',expiresAt:now+300000,destination:{latitude:40.0009,longitude:-8,relativeAltitudeM:10}};
  const commands=[];
  const control={closed:false,open:async()=>{},close(){this.closed=true;},async command(id,params){
    this.beforeCommand?.(id);
    commands.push({id,params});
    if(id===176)state.heartbeat.customMode=4;
    if(id===400){if(failure==='reject-arm')throw new Error('Arm rejected');state.heartbeat.armed=true;if(failure==='lost-ack')throw new Error('ACK timeout');}
    if(id===22){state.position.relativeAltitudeM=10;if(failure==='early-return')runner.returnRequested=true;}
    if(id===20){state.heartbeat.customMode=6;state.heartbeat.armed=false;state.position={...home};}
  },async goTo(destination){this.beforeCommand?.(86);commands.push({id:86});state.position={...destination};if(failure==='disconnect')this.closed=true;if(failure==='manual')state.heartbeat.customMode=5;}};
  runner=new MissionExecution({drone,missions:{missions:new Map([[m.id,m]])},revalidate:async()=>{},enabled:true,
    controlFactory:()=>control,clock:()=>now,pause:async ms=>{now+=ms;}});
  return {runner,m,state,control,commands};
}
test('execution requires enablement, explicit separate confirmation and a valid unconsumed approval',async()=>{
  const f=fixture();f.runner.enabled=false;
  await assert.rejects(f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'}),/desativada/);
  f.runner.enabled=true;
  await assert.rejects(f.runner.start(f.m.id,'sim',{id:'operator'}),/Confirmação/);
  f.m.status='draft';await assert.rejects(f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'}),/aprovada/);
  assert.equal(f.commands.length,0);
});
test('flight sequence completes with one ARM, one TAKEOFF, arrival and RTL confirmed by telemetry',async()=>{
  const f=fixture();await f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});await f.runner.task;
  assert.deepEqual(f.commands.map(c=>c.id),[176,400,22,86,20]);
  assert.equal(f.runner.current.phase,'completed');assert.equal(f.state.heartbeat.armed,false);
  assert.ok(f.runner.current.events.some(e=>e.phase==='arrived'));
  await assert.rejects(f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'}),/já iniciada/);
});

test('mission records preserve incident, arrival and completion independently of subsequent flights',async()=>{
  const f=fixture(),records=[];f.runner.onUpdate=async record=>{records.push(record);};
  await f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});await f.runner.task;
  const last=records.at(-1);
  assert.equal(last.incidentId,'alert-test');assert.equal(last.reachedDestination,true);assert.equal(last.phase,'completed');assert.ok(last.endedAt);
  assert.equal(records[0].phase,'checking');assert.equal(records[0].events.length,1);
  f.runner.history=()=>[last];f.runner.current=null;
  assert.equal(f.runner.snapshot(f.m.id).execution.id,last.id);
  assert.equal(f.runner.snapshot('other').execution,null);
});
test('concurrent starts cannot race through process verification',async()=>{
  const f=fixture();let release;f.control.open=()=>new Promise(r=>{release=r;});
  const first=f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});
  await assert.rejects(f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'}),/ativa/);
  release();await first;await f.runner.task;assert.equal(f.commands.filter(c=>c.id===400).length,1);
});
test('denied commands and missing ACK do not cause repeated arm/takeoff; uncertain arm returns if telemetry says armed',async()=>{
  for(const failure of ['reject-arm','lost-ack']){
    const f=fixture({failure});await f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});await f.runner.task;
    assert.equal(f.commands.filter(c=>c.id===400).length,1);assert.equal(f.commands.filter(c=>c.id===22).length,0);
    assert.equal(f.commands.filter(c=>c.id===20).length,failure==='lost-ack'?1:0);
  }
});
test('loss of connection and external mode change stop automation without reconnect or overriding pilot mode',async()=>{
  for(const [failure,phase] of [['disconnect','connection_lost'],['manual','manual_intervention']]){
    const f=fixture({failure});await f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});await f.runner.task;
    assert.equal(f.runner.current.phase,phase);assert.equal(f.commands.filter(c=>c.id===20).length,0);assert.equal(f.control.closed,true);
  }
});
test('early return skips outbound target and never repeats RTL',async()=>{
  const f=fixture({failure:'early-return'});await f.runner.start(f.m.id,`EXECUTAR SIMULADOR ${f.m.id}`,{id:'operator'});await f.runner.task;
  assert.equal(f.commands.filter(c=>c.id===86).length,0);assert.equal(f.commands.filter(c=>c.id===20).length,1);assert.equal(f.runner.current.phase,'completed');
});
test('failed OS verification cannot open a command socket',async()=>{
  const control=new SitlControl({verify:async()=>{throw new Error('Wrong process');}});
  await assert.rejects(control.open(),/Wrong process/);assert.equal(control.socket,null);
});
test('MAVLink command ACK decoder accepts v1 minimum length and rejects a wrong checksum',()=>{
  const payload=Buffer.from([144,1,0]),packet=encodeMavlink(77,payload,143),received=[];
  const reader=new MavlinkReader(m=>received.push(m));reader.push(packet);
  assert.equal(received.length,1);assert.equal(received[0].payload.readUInt16LE(0),400);
  packet[6]^=1;reader.push(packet);assert.equal(received.length,1);
});
