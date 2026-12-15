import target from './config.mjs';
import {readR086,checkSchedule,summarize,mergeSchedule,heading,projectCycles} from './migration.mjs';
import {encode,sha,signDevice} from './signing.mjs';

export const marker='vita365-connected-r086';
let dbPromise;
function database(){
 return dbPromise??=new Promise((resolve,reject)=>{
  const req=indexedDB.open('vita365-r086-table-connection',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('connection');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>resolve(req.result);
 });
}
async function setRecord(value){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('connection','readwrite');
  tx.objectStore('connection').put(value,'active');
  tx.oncomplete=()=>resolve();
  tx.onerror=tx.onabort=()=>reject(tx.error);
 });
}
async function getRecord(){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const req=db.transaction('connection').objectStore('connection').get('active');
  req.onsuccess=()=>resolve(req.result??null);
  req.onerror=()=>reject(req.error);
 });
}
function config(){
 if(!target)return null;
 const safe=address=>{
  const url=new URL(address);
  if(url.origin!==address||url.protocol!=='https:'&&!(url.hostname==='127.0.0.1'&&location.hostname==='127.0.0.1'))
   throw Error('ปลายทางสำหรับ VITA ไม่ถูกต้อง');
  return address;
 };
 return {site:safe(target.site),relay:safe(target.relay)};
}
export const isConfigured=()=>!!config();
function validateCommandUrl(address){
 if(typeof address!=='string')return null;
 try{
  const u=new URL(address);
  if(u.origin!=='https://chatgpt.com'||u.pathname!=='/dots'||u.username||u.password||u.hash||
    [...u.searchParams.keys()].length!==1||!/^[A-Za-z0-9][A-Za-z0-9_~-]{12,160}$/.test(u.searchParams.get('id')??''))return null;
  return u.href;
 }catch{return null}
}
const empty=()=>({...heading,plan:[],actual:[],actions:[],knownDays:[],dayTypes:{}});
const summary=s=>s.days+' วัน · '+s.activities+' รายการ · ตามแผน '+s.planMinutes+' นาที · ทำจริง '+s.actualMinutes+' นาที';
function download(snapshot,name){
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));
 link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
export function validCalendarNotes(rows){
 if(rows===undefined)return [];
 if(!Array.isArray(rows)||rows.length>1000)throw Error('รูปแบบวันสำคัญไม่ถูกต้อง');
 const ids=new Set();
 return rows.map(n=>{
  if(!n||typeof n.id!=='string'||!/^[a-f0-9-]{36}$/i.test(n.id)||ids.has(n.id)||
     typeof n.name!=='string'||!n.name.trim()||n.name.length>95||
     typeof n.date!=='string'||!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(n.date))
   throw Error('รูปแบบวันสำคัญไม่ถูกต้อง');
  const ms=Date.parse(n.date+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==n.date)
   throw Error('วันที่วันสำคัญไม่ถูกต้อง');
  ids.add(n.id);
  return {id:n.id,date:n.date,name:n.name.trim().normalize('NFC')};
 });
}
export function connection(callback){
 let record=null,data=null,status='ยังไม่ได้เชื่อมตาราง',mode='local',pending=null,inflight=null,failedOperation=null,commandUrl=null;
 const repaint=()=>callback({mode,status,version:data?.version,
   cycles:data&&projectCycles(data.snapshot),dayTypes:data?.snapshot.dayTypes,actual:data?.snapshot.actual??[],calendarNotes:mode==='linked'||mode==='offline'?validCalendarNotes(data?.calendarNotes):[],commandUrl:mode==='linked'?commandUrl:null});
 async function send(input){
  if(!record||!config()||record.relay!==config().relay||record.site!==config().site)throw Error('ปลายทางเปลี่ยน · กรุณาถอนการเชื่อมในเครื่องก่อนตั้งใหม่');
  const envelope=await signDevice(record,JSON.stringify(input));
  const ctl=new AbortController();
  const timeout=setTimeout(()=>ctl.abort(),12000);
  let response;
  try{
   response=await fetch(record.relay+'/v1/device',{method:'POST',credentials:'omit',redirect:'error',
    cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope),signal:ctl.signal});
  }finally{clearTimeout(timeout)}
  let result;
  try{result=await response.json()}catch{throw Error('ยังติดต่อแหล่งตารางไม่ได้')};
  if(!response.ok)throw Object.assign(Error(result.message||'ยังบันทึกไม่สำเร็จ'),{status:response.status});
  if(!Number.isSafeInteger(result.version))throw Error('ยังยืนยันผลไม่ได้');
  result.snapshot=checkSchedule(result.snapshot);
  result.calendarNotes=validCalendarNotes(result.calendarNotes);
  return result;
 }
 async function accept(result){
  if(data&&data.version>result.version)return;
  const {commandUrl:discard,...cacheable}=result;
  data=cacheable;mode='linked';status='เชื่อมตารางแล้ว · ตรวจล่าสุด '+new Intl.DateTimeFormat('th-TH',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'}).format();
  localStorage.setItem(marker,'linked');
  try{await setRecord({...record,last:cacheable})}catch{status+=' · แคชออฟไลน์บันทึกไม่สำเร็จ'}
 }
 async function pull(){
  if(!record||inflight)return;
  inflight=(async()=>{
   try{
    const result=await send({op:'snapshot'});
    commandUrl=validateCommandUrl(result.commandUrl);
    await accept(result);
   }
   catch(error){
    commandUrl=null;
    mode=mode==='pairing'?'pairing':'offline';
    status=(mode==='pairing'?'รออนุญาตเครื่อง · ':'อ่านจากแคช · ')+error.message;
   }
   finally{inflight=null;repaint()}
  })();
  await inflight;
 }
 async function init(){
  try{
   record=await getRecord();
   if(record){
    data=record.last??null;mode=data?'offline':'pairing';repaint();
    await pull();
   }else repaint();
  }catch{mode=localStorage.getItem(marker)==='linked'?'offline':'local';status='ไม่สามารถเปิดที่เก็บการเชื่อมในเครื่อง';repaint()}
 }
 async function pair(){
  const cfg=config();if(!cfg)throw Error('รุ่นนี้ยังไม่ได้กำหนดปลายทางส่วนตัว');
  if(record)return;
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const publicKey=encode(await crypto.subtle.exportKey('spki',keys.publicKey));
  const next={...cfg,privateKey:keys.privateKey,publicKey,id:await sha(publicKey)};
  await setRecord(next);record=next;mode='pairing';status='เปิดหน้าอนุญาตแล้วเทียบรหัสเครื่อง';repaint();
 }
 async function disconnect(){
  if(inflight)throw Error('รอการอ่านหรือบันทึกครั้งปัจจุบันก่อน');
  await setRecord(null);
  record=null;data=null;commandUrl=null;mode='local';pending=null;failedOperation=null;
  localStorage.removeItem(marker);
  status='กลับมาใช้ตารางเดิมในเครื่องแล้ว';repaint();
 }
 async function write(op,payload){
  if(mode!=='linked'||!data||inflight)return 'ยังเขียนไม่ได้ · รอเชื่อมออนไลน์ก่อน';
  const value=JSON.stringify({op,...payload});
  const input=failedOperation?.value===value?failedOperation.input:
   {op,...payload,expectedVersion:data.version,requestId:crypto.randomUUID()};
  let message='';
  inflight=(async()=>{
   try{await accept(await send(input));failedOperation=null}
   catch(error){failedOperation=!error.status||error.status>=500?{value,input}:null;message=error.message;status=message}
   finally{inflight=null;repaint()}
  })();
  await inflight;
  return message;
 }
 function panel(mount,actions){
  const box=document.createElement('section');
  box.className='tile';
  box.innerHTML=`<b>เชื่อมน้อยพอกับดีงาม</b><p role="status"></p>
  <button class="primary" type="button" data-sync="pair">เชื่อม iPhone เครื่องนี้</button><a data-sync="allow" target="_blank" rel="noopener" hidden>เปิดหน้าอนุญาต</a>
  <button class="primary" type="button" data-sync="pull" hidden>ตรวจสถานะการเชื่อม</button>
  <details style="margin-top:12px"><summary>สำรองหรือนำเข้าตาราง (ไม่บังคับ)</summary>
  <button type="button" data-sync="backup">สำรองข้อมูลเดิมในเครื่อง</button>
  <label style="display:block">ตรวจไฟล์สำรองตาราง<input type="file" accept=".json,application/json"></label>
  <p data-sync="review"></p><details data-sync="details" hidden><summary>ดูชื่อกิจกรรมที่จะส่ง</summary><ul></ul></details><button type="button" data-sync="import" hidden>ยืนยันนำเข้าเฉพาะตาราง</button>
  <button type="button" data-sync="export" hidden>ดาวน์โหลดตารางที่เชื่อม</button>
  <button type="button" data-sync="leave" hidden>กลับไปใช้ตารางเดิมในเครื่อง</button></details>`;
  mount.append(box);
  const control=name=>box.querySelector('[data-sync="'+name+'"]');
  const note=box.querySelector('[role=status]');
  note.textContent=status;
  const report=()=>{
   const old=readR086(actions.localBackup());
   const start=data?.snapshot??empty();
   control('review').textContent='ตารางเดิมในเครื่อง '+summary(summarize(old.snapshot))+' | ตารางที่เชื่อม '+summary(summarize(start));
   control('import').hidden=true;
   const details=control('details');
   details.hidden=!pending;
   details.querySelector('ul').replaceChildren();
   if(!pending)return;
   for(const row of [...pending.snapshot.plan,...pending.snapshot.actual,...pending.snapshot.actions]){
    const item=document.createElement('li');
    item.textContent=row.title;
    details.querySelector('ul').append(item);
   }
   const result=mergeSchedule(structuredClone(start),pending.snapshot);
   control('review').textContent='ก่อนนำเข้า '+summary(result.before)+' | หลังนำเข้า '+summary(result.after)+
    (pending.ignoredLegacy?' | ตารางเก่าใน life31/roster ยังเก็บในไฟล์สำรองเดิม':'');
   control('import').hidden=mode!=='linked'||!data;
  };
  try{report()}catch(error){control('review').textContent=error.message}
  control('backup').onclick=actions.downloadLocal;
  control('pair').hidden=!!record;
  control('pair').disabled=!config();
  control('pair').onclick=async()=>{
   control('pair').disabled=true;
   try {
    const original=summarize(readR086(actions.localBackup()).snapshot);
    if((original.planMinutes||original.actualMinutes)&&!confirm('หลังเชื่อม หน้าปัดจะแสดงตารางส่วนตัว รายการเดิมยังอยู่ในเครื่อง ไม่มีการย้ายข้อมูล กดกลับไปใช้ตารางเดิมได้ ต้องการเชื่อมหรือไม่?'))return;
    await pair();
   }catch(error){note.textContent=error.message}
   finally{if(!record)control('pair').disabled=!config()}
  };
  control('pull').hidden=!record||mode==='pairing';
  control('pull').onclick=pull;
  control('allow').hidden=!record||mode!=='pairing';
  if(record&&config()?.site===record.site){
   control('allow').href=record.site+'/device/connect#publicKey='+record.publicKey;
   control('allow').textContent='เปิดหน้าอนุญาต · รหัส '+record.id.slice(0,12);
   control('allow').style.cssText='display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid #51e2cf;border-radius:12px;color:#51e2cf;text-decoration:none';
   if(control('allow').hidden)control('allow').style.display='none';
  }
  control('export').hidden=!data;
  control('export').onclick=()=>download(data.snapshot,'VITA365-schedule.json');
  control('leave').hidden=!record;
  control('leave').onclick=()=>{if(confirm('กลับไปใช้ตารางเดิมบนเครื่องนี้หรือไม่? ตารางที่เชื่อมยังอยู่ในฐานส่วนตัว'))disconnect().catch(e=>{note.textContent=e.message})};
  box.querySelector('input').onchange=async event=>{
   pending=null;control('import').hidden=true;
   try{
    const file=event.target.files[0];if(!file)return;
    if(file.size>8*1024*1024)throw Error('ไฟล์เกิน 8 MB');
    const raw=JSON.parse(await file.text());
    pending=raw?.format===heading.format?{snapshot:checkSchedule(raw)}:readR086(raw);
    report();
   }catch(error){pending=null;control('review').textContent=error.message}
  };
  control('import').onclick=async()=>{
   if(!pending)return;
   const review=pending;
   pending=null;
   const err=await write('import',{snapshot:review.snapshot});
   if(err){pending=review;status=err}
   else status='นำเข้าตารางสำเร็จ';
   repaint();
  };
 }
 return {init,pull,write,panel,get mode(){return mode},get status(){return status}};
}
