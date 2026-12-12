import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDispatch, WeatherProvider } from './droneDispatch.js';
import { createApplication } from '../http/app.js';
import { Engine } from '../domain/engine.js';
import { Auth } from '../http/auth.js';

function values(now=Date.now()) {
  const weather={available:true,validAt:now,visibilityAt:now,temperatureC:20,windMs:2,gustMs:3,precipitationMm:0,visibilityM:10000,weatherCode:1,isDay:true};
  const alert={id:'incident-test',deviceId:'GUARDIAN-002',status:'emergency',createdAt:new Date(now).toISOString(),events:[],
    location:{latitude:40.0001,longitude:-8,capturedAt:new Date(now).toISOString(),source:'device',historical:false}};
  const drone={enabled:true,connected:true,readOnly:true,simulationOnly:true,positionFresh:true,gpsFresh:true,heartbeat:{receivedAt:now,armed:false},
    position:{latitude:40,longitude:-8,receivedAt:now},gps:{fixType:3,receivedAt:now},battery:{remainingPercent:90,receivedAt:now}};
  return {weather,alert,drone};
}
test('dispatch assessment fails closed for weather, GPS, battery, age and distance',()=>{
  const now=Date.now(),v=values(now),w={technician:v.weather,drone:v.weather};
  const base=evaluateDispatch(v.alert,v.drone,w,now);
  assert.equal(base.canPrepareSimulation,true); assert.equal(base.realFlightValidated,false); assert.equal(base.executionEnabled,false);
  assert.ok(base.distanceM>10&&base.distanceM<12);
  for(const patch of [{windMs:6},{gustMs:9},{precipitationMm:0.1},{visibilityM:500},{visibilityM:null},{temperatureC:-1},{weatherCode:95},{isDay:false},{validAt:now-1800001},{available:false}]) {
    assert.equal(evaluateDispatch(v.alert,v.drone,{...w,technician:{...v.weather,...patch}},now).canPrepareSimulation,false,JSON.stringify(patch));
  }
  for(const patch of [{connected:false},{battery:{remainingPercent:20,receivedAt:now}},{battery:null},{gps:{fixType:0,receivedAt:now}},{position:{...v.drone.position,receivedAt:now-6000}}])
    assert.equal(evaluateDispatch(v.alert,{...v.drone,...patch},w,now).canPrepareSimulation,false);
  for(const patch of [{location:null},{resolvedAt:new Date(now).toISOString()},{location:{...v.alert.location,capturedAt:new Date(now-300001).toISOString()}},{location:{...v.alert.location,latitude:41}}])
    assert.equal(evaluateDispatch({...v.alert,...patch},v.drone,w,now).canPrepareSimulation,false);
});
test('weather sends rounded coordinates, caches requests and rejects bad or missing model values',async()=>{
  const now=Date.now();let count=0;
  const service=new WeatherProvider(async url=>{
    count++;assert.equal(url.hostname,'api.open-meteo.com');assert.equal(url.searchParams.get('latitude'),'40.1235');assert.equal(url.searchParams.get('wind_speed_unit'),'ms');
    return {ok:true,json:async()=>({current:{time:now/1000,temperature_2m:20,wind_speed_10m:2,wind_gusts_10m:3,precipitation:0,weather_code:0,is_day:1},hourly:{time:[now/1000],visibility:[10000]}})};
  },()=>now);
  const point={latitude:40.1234567,longitude:-8.1234567};
  const responses=await Promise.all([service.get(point),service.get(point)]);
  assert.equal(count,1);assert.equal(responses[0].available,true);
  const broken=new WeatherProvider(async()=>({ok:true,json:async()=>({current:null})}),()=>now);
  assert.equal((await broken.get(point)).available,false);
  const unavailable=new WeatherProvider(async()=>{throw new Error('offline');},()=>now);
  assert.equal((await unavailable.get(point)).available,false);
});
async function fixture(){
  const v=values(),engine=new Engine();engine.seed();engine.alerts=[v.alert];
  engine.registerDevice({id:v.alert.deviceId,name:'Wearable de ensaio',source:'simulated'},'Teste');
  const auth=new Auth(engine.technicians,'test-password');let saveFails=false;
  const weather={get:async()=>structuredClone(v.weather)};
  const drone={snapshot:()=>structuredClone(v.drone)};
  const runtime=createApplication(engine,{save:async()=>{if(saveFails)throw new Error('Persistence failed');}},auth,drone,weather);
  await new Promise(resolve=>runtime.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${runtime.server.address().port}/api/`;
  const cookie=email=>'guardian_session='+auth.login(email,'test-password').token;
  const operator=cookie('operador@guardian.local'),tech=cookie('tecnico2@guardian.local');
  const call=(path,body,session=operator)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie:session,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {v,engine,runtime,call,operator,tech,weather,failSave:()=>{saveFails=true;},close:async()=>{runtime.closeSockets();await new Promise(resolve=>runtime.server.close(resolve));}};
}
test('nearby scenario isolates synthetic weather, keeps GPS nearby after ticks and permits approval only after explicit review',async()=>{
  const f=await fixture();try{
    const route='simulator/drone-nearby-alert';
    assert.equal((await f.call(route,{confirmTest:true},f.tech)).status,403);
    assert.equal((await f.call(route,{})).status,400);
    f.v.drone.readOnly=false;assert.equal((await f.call(route,{confirmTest:true})).status,400);f.v.drone.readOnly=true;
    f.weather.get=async()=>{throw new Error('No external weather permitted for the synthetic scenario');};
    const response=await f.call(route,{confirmTest:true});assert.equal(response.status,201);
    const scenario=await response.json(),path=`alerts/${scenario.alertId}/`;
    const assessment=await(await f.call(path+'drone-assessment')).json();
    assert.ok(assessment.distanceM>90&&assessment.distanceM<110);assert.equal(assessment.weather.technician.synthetic,true);assert.equal(assessment.canPrepareSimulation,true);
    f.engine.tick();const device=f.engine.devices.find(d=>d.id==='GUARDIAN-DRONE-TEST');assert.equal(device.lastGpsFix.longitude,-8);
    const draft=await(await f.call(path+'drone-decision',{decision:'prepare_simulation',reviewed:true,relativeAltitudeM:10})).json();
    assert.equal((await f.call(`drone/missions/${draft.mission.id}/approve`,{confirmation:`APROVAR SIMULACAO ${draft.mission.id}`})).status,200);
    assert.equal((await f.call(`drone/missions/${draft.mission.id}/execute`,{})).status,501);
    const alert=f.engine.alerts.find(a=>a.id===scenario.alertId);alert.testScenario.expiresAt=Date.now()-1;
    assert.equal((await(await f.call(path+'drone-assessment')).json()).canPrepareSimulation,false);
    assert.equal((await f.call(route,{confirmTest:true})).status,400);
  }finally{await f.close();}
});
test('incident dispatch requires operator, fixed GPS destination, explicit decision and fresh weather at approval',async()=>{
  const f=await fixture();
  try{
    const path='alerts/incident-test/';
    assert.equal((await f.call(path+'drone-assessment',undefined,'')).status,401);
    assert.equal((await f.call(path+'drone-assessment',undefined,f.tech)).status,403);
    assert.equal((await f.call(path+'drone-decision',{decision:'prepare_simulation',relativeAltitudeM:10})).status,400);
    const response=await f.call(path+'drone-decision',{decision:'prepare_simulation',relativeAltitudeM:10,reviewed:true,destination:{latitude:0,longitude:0}});
    assert.equal(response.status,200);
    const {mission}=await response.json();assert.equal(mission.destination.latitude,40.0001);assert.equal(mission.incidentId,'incident-test');
    assert.equal(f.engine.alerts[0].droneDecision.missionId,mission.id);
    const approve=`drone/missions/${mission.id}/approve`,body={confirmation:`APROVAR SIMULACAO ${mission.id}`};
    f.v.weather.gustMs=20;assert.equal((await f.call(approve,body)).status,400);
    f.v.weather.gustMs=3;assert.equal((await f.call(approve,body)).status,200);
    assert.equal((await f.call(`drone/missions/${mission.id}/execute`,{})).status,501);
    const decline=await f.call(path+'drone-decision',{decision:'do_not_send',reviewed:true,reason:'Operador prefere apoio por terra.'});
    assert.equal(decline.status,200);
    const list=await(await f.call('drone/missions')).json();assert.equal(list[0].status,'cancelled');
    assert.equal((await f.call(approve,body)).status,400);
    const snapshot=structuredClone(f.engine.snapshot()),restored=new Engine();restored.restore(snapshot);
    assert.equal(restored.alerts[0].droneDecision.decision,'do_not_send');
  }finally{await f.close();}
});
test('failed persistence rolls back the decision and removes the newly created mission',async()=>{
  const f=await fixture();try{
    f.failSave();
    assert.equal((await f.call('alerts/incident-test/drone-decision',{decision:'prepare_simulation',relativeAltitudeM:10,reviewed:true})).status,400);
    assert.equal(f.engine.alerts[0].droneDecision,undefined);
    assert.deepEqual(await(await f.call('drone/missions')).json(),[]);
  }finally{await f.close();}
});
