import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { MavlinkReader, checksum } from './drone.js';
const execFileAsync=promisify(execFile);
const SYS=254,COMP=190;
// No arbitrary destination or remote transport: the independent command channel is pinned to local SITL.
export async function verifyLocalSitl(clientPort=0) {
  if(process.platform!=='win32')throw new Error('Execução disponível apenas no SITL Windows local verificado');
  const expected=path.join(process.env.USERPROFILE??'','Documents','Mission Planner','sitl','ArduCopter.exe');
  const script=String.raw`
$ErrorActionPreference = 'Stop'
$a = @(Get-NetTCPConnection -State Listen -LocalPort 5760)
$b = @(Get-NetTCPConnection -State Listen -LocalPort 5762)
if ($a.Count -ne 1 -or $b.Count -ne 1 -or $a[0].OwningProcess -ne $b[0].OwningProcess) { throw 'Listeners SITL invalidos' }
$p = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $a[0].OwningProcess)
if (-not [string]::Equals($p.ExecutablePath, $env:LG_SITL_BINARY, [StringComparison]::OrdinalIgnoreCase) -or $p.CommandLine -notmatch '--model\s+\+' -or $p.CommandLine -match '--serial|--uart|--sim-address') { throw 'Processo nao corresponde ao SITL interno autorizado' }
if ([int]$env:LG_CLIENT_PORT -gt 0) {
  $c = @(Get-NetTCPConnection -State Established -LocalPort 5762 -RemotePort ([int]$env:LG_CLIENT_PORT) -ErrorAction Stop)
  if ($c.Count -ne 1 -or $c[0].OwningProcess -ne $p.ProcessId -or $c[0].RemoteAddress -ne '127.0.0.1') { throw 'Peer TCP nao verificado' }
}
@{pid=$p.ProcessId;created=$p.CreationDate.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress
`;
  const {stdout}=await execFileAsync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,timeout:7000,env:{...process.env,LG_SITL_BINARY:expected,LG_CLIENT_PORT:String(clientPort)}});
  return JSON.parse(stdout.trim());
}
export function encodeMavlink(id,payload,extra,sequence=0) {
  const header=Buffer.from([254,payload.length,sequence&255,SYS,COMP,id]);
  const packet=Buffer.concat([header,payload,Buffer.alloc(2)]);
  packet.writeUInt16LE(checksum(packet.subarray(1,-2),extra),packet.length-2);return packet;
}
export class SitlControl {
  socket=null; seq=0; waiters=new Set(); heartbeat=null; identity=null; lastStatus=''; closed=false;
  constructor({verify=verifyLocalSitl}={}){this.verify=verify;}
  receive(m){
    if(m.systemId!==1||m.componentId!==1)return;
    if(m.id===253)this.lastStatus=m.payload.subarray(1,51).toString('utf8').replace(/\0.*$/s,'');
    for(const w of [...this.waiters])w(m);
  }
  waitFor(match,timeoutMs=8000){
    let finish;
    const promise=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(new Error(`Sem resposta MAVLink. ${this.lastStatus}`)),timeoutMs);
      const listener=m=>{try{const value=match(m);if(value!==undefined)finish(null,value);}catch(e){finish(e);}};
      finish=(error,value)=>{clearTimeout(timer);this.waiters.delete(listener);error?reject(error):resolve(value);};
      listener.cancel=reason=>finish(new Error(reason));this.waiters.add(listener);
    });
    return {promise,cancel:()=>finish?.(new Error('Pedido cancelado'))};
  }
  async open(){
    this.identity=await this.verify();
    this.socket=new net.Socket();
    const reader=new MavlinkReader(m=>this.receive(m));
    this.socket.on('data',b=>reader.push(b));
    this.socket.on('error',e=>{this.lastStatus=e.message;});
    this.socket.on('close',()=>{this.closed=true;clearInterval(this.heartbeat);for(const w of [...this.waiters])w.cancel('Canal SITL fechado');});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.socket.destroy();reject(new Error('Timeout TCP SITL'));},5000);
      this.socket.once('error',e=>{clearTimeout(timer);reject(e);});
      this.socket.connect(5762,'127.0.0.1',()=>{clearTimeout(timer);resolve();});});
    await this.checkIdentity();
    // A dedicated GCS heartbeat starts only after explicit execution confirmation, on the verified socket.
    this.sendHeartbeat();this.heartbeat=setInterval(()=>{try{this.sendHeartbeat();}catch{this.close();}},1000);
    for(const [name,expected] of [['FS_GCS_ENABLE',1],['FS_GCS_TIMEOUT',5],['MAV_GCS_SYSID',SYS],['SIM_SPEEDUP',1]]){
      const value=await this.parameter(name);
      if(Math.abs(value-expected)>0.01)throw new Error(`SITL: ${name} deve ser ${expected}; reinicia com start-sitl.ps1 atualizado`);
    }
  }
  async checkIdentity(){
    if(this.closed||!this.socket||this.socket.destroyed)throw new Error('Canal SITL desligado');
    const identity=await this.verify(this.socket.localPort);
    if(identity.pid!==this.identity.pid||identity.created!==this.identity.created)throw new Error('A identidade do processo SITL mudou');
  }
  write(id,payload,crc){if(this.closed||!this.socket||this.socket.destroyed)throw new Error('Canal SITL desligado');this.socket.write(encodeMavlink(id,payload,crc,this.seq++));}
  sendHeartbeat(){const p=Buffer.alloc(9);p[4]=6;p[5]=8;p[7]=4;p[8]=3;this.write(0,p,50);}
  async parameter(name){
    const waiter=this.waitFor(m=>m.id===22&&m.payload.subarray(8,24).toString('ascii').replace(/\0.*$/s,'')===name?m.payload.readFloatLE(0):undefined);
    const p=Buffer.alloc(20);p.writeInt16LE(-1,0);p[2]=1;p[3]=1;p.write(name,4,16,'ascii');
    try{this.write(20,p,214);}catch(e){waiter.cancel();try{await waiter.promise;}catch{}throw e;}return waiter.promise;
  }
  async command(command,params=[]){
    await this.checkIdentity();
    this.beforeCommand?.(command);
    const waiter=this.waitFor(m=>{
      if(m.id!==77||m.payload.readUInt16LE(0)!==command)return;
      if(m.payload[8]&&m.payload[8]!==SYS)return;
      if(m.payload[9]&&m.payload[9]!==COMP)return;
      const result=m.payload[2];if(result===5)return;
      if(result!==0)throw new Error(`Comando ${command} recusado (MAV_RESULT ${result}). ${this.lastStatus}`);
      return true;
    },12000);
    const p=Buffer.alloc(33);for(let i=0;i<7;i++)p.writeFloatLE(params[i]??0,i*4);
    p.writeUInt16LE(command,28);p[30]=1;p[31]=1;
    // Exactly one transmission. In particular ARM and TAKEOFF are never retried.
    try{this.write(76,p,152);}catch(e){waiter.cancel();try{await waiter.promise;}catch{}throw e;}return waiter.promise;
  }
  async goTo(destination){
    await this.checkIdentity();
    this.beforeCommand?.(86);
    const p=Buffer.alloc(53);p.writeInt32LE(Math.round(destination.latitude*1e7),4);p.writeInt32LE(Math.round(destination.longitude*1e7),8);
    p.writeFloatLE(destination.relativeAltitudeM,12);p.writeUInt16LE(3576,48);p[50]=1;p[51]=1;p[52]=6;
    this.write(86,p,5);
  }
  close(){this.closed=true;clearInterval(this.heartbeat);for(const w of [...this.waiters])w.cancel('Canal SITL terminado');this.socket?.destroy();}
}
