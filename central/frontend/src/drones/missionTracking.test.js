import {test} from 'node:test';
import assert from 'node:assert/strict';
import {missionTracking,executionResult} from './missionTracking.js';
test('distance follows the destination outbound and home on return; stale GPS hides live metrics',()=>{
  const e={phase:'outbound',destination:{latitude:40.0009,longitude:-8},home:{latitude:40,longitude:-8}};
  const t={connected:true,positionFresh:true,gpsFresh:true,heartbeat:{receivedAt:10000},gps:{receivedAt:10000,fixType:3},position:{receivedAt:10000,latitude:40,longitude:-8,relativeAltitudeM:10},battery:{receivedAt:10000,remainingPercent:80}};
  assert.ok(missionTracking(e,t,10000).distance>99);
  assert.equal(missionTracking({...e,phase:'returning'},t,10000).distance,0);
  assert.equal(missionTracking(e,t,16000).positionFresh,false);
  assert.equal(missionTracking(e,t,16000).distance,null);
  assert.equal(missionTracking(e,t,16000).battery,null);
});
test('an early return is never reported as reaching the technician',()=>{
  assert.match(executionResult({phase:'completed',returnRequested:true,events:[]}),/Regresso antecipado/);
  assert.match(executionResult({phase:'completed',events:[{phase:'arrived'}]}),/Destino alcançado/);
});
