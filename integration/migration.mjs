const shape=(value,fields)=>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!fields.includes(k)))throw Error('โครงสร้างตารางไม่ถูกต้อง');
};
const number=(v,low,high)=>Number.isSafeInteger(v)&&v>=low&&v<=high;
const text=(v,max=1000)=>{
 if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f]/.test(v))throw Error('ชื่อกิจกรรมไม่ถูกต้อง');
 return v;
};
const stamp=/^\d{4}-\d{2}-\d{2}$/;
const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
const base=day=>{
 if(!stamp.test(day)||typeof day!=='string'||!day.startsWith('20'))throw Error('วันที่ต้องเป็น ค.ศ. 2000–2099');
 const ms=Date.parse(day+'T00:00:00Z');
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==day)throw Error('วันที่ไม่ถูกต้อง');
 return ms/60000;
};
const dayOf=minute=>new Date(minute*60000).toISOString().slice(0,10);
const minOf=time=>{
 if(typeof time!=='string'||!clock.test(time))throw Error('เวลาไม่ถูกต้อง');
 return Number(time.slice(0,2))*60+Number(time.slice(3));
};
const r086Category=(n,i,category)=>{
 if(number(category,0,7))return category;
 if(/โปรเจกต์ส่วนตัว|เรียน|อ่านหนังสือ/.test(n)||i===8)return 5;
 if(/ครอบครัว|งานอดิเรก|เล่นเกม/.test(n)||i===9)return 6;
 return [0,1,2,2,3,4,3,7,5,6,7,7][i];
};
const validMinute=v=>number(v,base('2000-01-01')-1440,base('2099-12-31')+6*1440);
const rowId=/^[a-zA-Z0-9_-]{1,130}$/;
export const heading={format:'VITA365-schedule',version:1,timezone:'Asia/Bangkok'};

export function readR086(raw){
 if(raw?.format!=='VITA365-backup'||raw.version!==1||!raw.data||typeof raw.data!=='object'||Array.isArray(raw.data))throw Error('ใช้ไฟล์สำรอง VITA 365 รุ่น R086');
 const d=raw.data, plan=[],actual=[],actions=[], knownDays=[];
 const dayTypes=Object.fromEntries(Object.entries(d.dayTypes??{}).map(([day,kind])=>{
  base(day);
  if(!number(kind,0,3))throw Error('ประเภทวันไม่ถูกต้อง');
  if(kind===3)knownDays.push(day);
  return [day,kind];
 }).filter(([,kind])=>kind!==3));
 if(d.cycles46!==undefined&&(!d.cycles46||typeof d.cycles46!=='object'||Array.isArray(d.cycles46)))throw Error('แผนไม่ถูกต้อง');
 for(const [day,cycle] of Object.entries(d.cycles46??{})){
  const origin=base(day);
  if(cycle?.date!==day||!Array.isArray(cycle.items)||cycle.items.length>12)throw Error('แผนวันที่ '+day+' ไม่ถูกต้อง');
  knownDays.push(day);
  let cursor=origin+minOf(cycle.start),used=0;
  for(const [index,item] of cycle.items.entries()){
   if(!item||!number(item.i,0,11)||!number(item.v,0,1440))throw Error('ชนิดหรือระยะเวลากิจกรรมผิด');
   if(!item.v)continue;
   if(cycle.fixed&&!number(item.offset,-1440,4320)||!cycle.fixed&&item.g!==undefined&&!number(item.g,0,1440))throw Error('ตำแหน่งกิจกรรมผิด');
   const start=cycle.fixed?origin+item.offset:cursor+(used++?item.g??0:0);
   const title=text(item.n);
   plan.push({id:'r086-'+day+'-'+index,title,start,minutes:item.v,nativeType:item.i,
    category:r086Category(title,item.i,item.group74),locked:item.locked===true,cycleDate:day});
   cursor=start+item.v;
  }
 }
 if(d.actions50!==undefined&&!Array.isArray(d.actions50))throw Error('บันทึกกิจกรรมจริงไม่ถูกต้อง');
 for(const [i,a] of (d.actions50??[]).entries()){
  if(!a||!['done','extend','skip'].includes(a.action)||!validMinute(a.at))throw Error('บันทึกกิจกรรมจริงไม่ถูกต้อง');
  const title=text(a.n),nativeType=number(a.i,0,11)?a.i:11;
  actions.push({id:'r086-action-'+a.at+'-'+i,title,action:a.action,at:a.at});
  if(a.action==='done'&&number(a.actualMinutes,1,1440)&&validMinute(a.start)){
   actual.push({id:'r086-actual-'+a.at+'-'+i,title,start:a.start,minutes:a.actualMinutes,category:r086Category(title,nativeType)});
  }
 }
 const ignoredLegacy=Boolean(Object.keys(d.life31??{}).length||d.lifeRepeat36||Object.keys(d.roster??{}).length);
 return {snapshot:checkSchedule({...heading,plan,actual,actions,knownDays,dayTypes}),ignoredLegacy};
}

export function checkSchedule(input){
 shape(input,['format','version','timezone','plan','actual','actions','knownDays','dayTypes']);
 if(input.format!==heading.format||input.version!==1||input.timezone!==heading.timezone)throw Error('รูปแบบไฟล์ตารางไม่รองรับ');
 for(const k of ['plan','actual','actions','knownDays'])if(!Array.isArray(input[k])||input[k].length>5000)throw Error('รายการไม่ถูกต้องหรือเกินขนาด');
 if(!input.dayTypes||typeof input.dayTypes!=='object'||Array.isArray(input.dayTypes))throw Error('ประเภทวันไม่ถูกต้อง');
 const dayTypes=Object.fromEntries(Object.entries(input.dayTypes).map(([d,n])=>{
  base(d);
  if(!number(n,0,2))throw Error('ประเภทวันไม่ถูกต้อง · วันป่วยเก็บในเครื่องเท่านั้น');
  return [d,n];
 }));
 const unique=(rows,fields,validate)=>{
  const ids=new Set();
  return rows.map(row=>{
   shape(row,fields);
   if(typeof row.id!=='string'||!rowId.test(row.id)||ids.has(row.id))throw Error('รหัสรายการซ้ำหรือไม่ถูกต้อง');
   ids.add(row.id);
   return validate(row);
  });
 };
 const common=['id','title','start','minutes','category'];
 const rowCheck=row=>{
  text(row.title);
  if(!validMinute(row.start)||!number(row.minutes,1,1440)||!number(row.category,0,7))throw Error('เวลา/หมวดไม่ถูกต้อง');
  return row;
 };
 const plan=unique(input.plan,[...common,'nativeType','locked','cycleDate','removed'],row=>{
  rowCheck(row);
  if(!number(row.nativeType,0,11)||typeof row.locked!=='boolean'||(row.removed!==undefined&&row.removed!==true))throw Error('แผนไม่ถูกต้อง');
  if(row.cycleDate!==undefined)base(row.cycleDate);
  return row;
 });
 const actual=unique(input.actual,[...common,'planId'],row=>{
  rowCheck(row);
  if(row.planId!==undefined&&(typeof row.planId!=='string'||!rowId.test(row.planId)))throw Error('รหัสแผนไม่ถูกต้อง');
  return row;
 });
 const actions=unique(input.actions,['id','title','action','at'],row=>{
  text(row.title);
  if(!validMinute(row.at)||!['done','extend','skip'].includes(row.action))throw Error('ประวัติไม่ถูกต้อง');
  return row;
 });
 const byCycle=new Map();
 for(const row of plan.filter(r=>!r.removed)){
  const cycle=row.cycleDate??dayOf(row.start);
  const count=(byCycle.get(cycle)??0)+1;
  if(count>12)throw Error('เกิน 12 กิจกรรมในแผนวันที่ '+cycle);
  byCycle.set(cycle,count);
 }
 const knownDays=[...new Set(input.knownDays.map(d=>{base(d);return d}))].sort();
 return structuredClone({...heading,plan,actual,actions,knownDays,dayTypes});
}

export function summarize(snapshot){
 const rows=snapshot.plan.filter(r=>!r.removed);
 const days=new Set([...snapshot.knownDays,...Object.keys(snapshot.dayTypes)]);
 const byCategory=Array(8).fill(0);
 const edges=[];
 for(const r of rows){
  days.add(dayOf(r.start));days.add(dayOf(r.start+r.minutes-1));
  edges.push([r.start,r.category,1],[r.start+r.minutes,r.category,-1]);
 }
 const counts=Array(8).fill(0);
 let previous=0,concurrent=0,overlapMinutes=0;
 edges.sort((a,b)=>a[0]-b[0]);
 for(const [time,category,change] of edges){
  if(concurrent===1)byCategory[counts.indexOf(1)]+=time-previous;
  if(concurrent>1)overlapMinutes+=time-previous;
  counts[category]+=change;concurrent+=change;previous=time;
 }
 return {days:days.size,activities:rows.length,planMinutes:byCategory.reduce((a,b)=>a+b,0),byCategory,overlapMinutes,
  actualMinutes:snapshot.actual.reduce((n,r)=>n+r.minutes,0),actualEntries:snapshot.actual.length};
}

export function fromState(state){
 return checkSchedule({...heading,plan:state.plan,actual:state.actual.map(({locked,...r})=>r),actions:state.actions??[],
  knownDays:state.knownDays??[],dayTypes:state.dayTypes});
}

export function mergeSchedule(state,input){
 const before=fromState(state), incoming=checkSchedule(input);
 const union=(a,b)=>{
  const rows=new Map(a.map(row=>[row.id,row]));
  for(const row of b){
   const old=rows.get(row.id);
   const same=old&&Object.keys({...old,...row}).every(k=>old[k]===row[k]);
   if(old&&!same)throw Error('รหัสรายการมีข้อมูลต่างจากตาราง · '+row.id);
   if(!old)rows.set(row.id,row);
  }
  return [...rows.values()];
 };
 for(const [day,kind] of Object.entries(incoming.dayTypes))if(day in before.dayTypes&&before.dayTypes[day]!==kind)
  throw Error('ประเภทวันขัดแย้ง · '+day);
 const next=checkSchedule({...heading,plan:union(before.plan,incoming.plan),actual:union(before.actual,incoming.actual),
  actions:union(before.actions,incoming.actions),knownDays:[...before.knownDays,...incoming.knownDays],
  dayTypes:{...before.dayTypes,...incoming.dayTypes}});
 const stats=summarize(next);
 if(stats.overlapMinutes)throw Error('ตารางมีเวลาชน '+stats.overlapMinutes+' นาที · ยังไม่ส่งเข้าฐาน');
 Object.assign(state,next);
 return {before:summarize(before),after:stats};
}

export function projectCycles(snapshot){
 const cycles=Object.fromEntries(snapshot.knownDays.map(d=>[d,{date:d,start:'00:00',fixed:true,items:[]}]));
 for(const row of snapshot.plan.filter(row=>!row.removed)){
  const day=row.cycleDate??dayOf(row.start);
  const cycle=cycles[day]??={date:day,start:'00:00',fixed:true,items:[]};
  cycle.items.push({pilotId:row.id,n:row.title,i:row.nativeType,offset:row.start-base(day),
   v:row.minutes,locked:row.locked,group74:row.category});
 }
 return cycles;
}
