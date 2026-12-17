/**
 * Loan Return Book – email reminders and shared storage
 * Keeps the app's loans in this Google Sheet, emails reminders on the days chosen
 * on the app's Reminders page, and records Paid / Will pay tomorrow from the email.
 *
 * HOW TO INSTALL (about 5 minutes, same as the Salary Book)
 * 1. Go to sheets.google.com and create a blank spreadsheet, e.g. "Loan Book".
 * 2. Extensions > Apps Script. Delete what is there and paste in ALL of this file. Save.
 * 3. Deploy > New deployment > gear icon > Web app.
 *      Execute as: Me.   Who has access: Anyone.
 *    Press Deploy and allow the permissions Google asks for.
 * 4. Copy the Web app URL (it ends in /exec).
 * 5. In the app, open Reminders, paste the URL, enter the email for reminders
 *    and choose a PIN. Use the same URL and PIN on your other phones.
 *
 * Updating later: Deploy > Manage deployments > pencil > New version > Deploy.
 * Version 1.2 starts with reminders OFF after an update from an older version: it forgets
 * the old email address and old email buttons stop working. Choose again in the app.
 * Version 1.3 works out emails after an extra amount has reduced the principal.
 * Forgot the PIN: Project Settings > Script Properties, delete PIN, then connect again.
 *
 * SECURITY: every request needs the PIN (10 wrong tries lock it for 10 minutes).
 * Each email button carries a signature that works for that one payment only.
 * This file is built from src/core.js and src/script.gs. Do not edit the maths here.
 */
const SCRIPT_VERSION = '1.3';
const APP_URL = 'https://lalithanaturals.github.io/loanapp/';
const TZ = 'Asia/Kolkata';

const today = () => Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
/* Shared loan maths: the app and the email script both run this exact code. */
const esc=s=>String(s===undefined||s===null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const nf=n=>{n=Math.round(n)||0;const s=String(Math.abs(n));return (n<0?'-':'')+(s.length>3?s.slice(0,-3).replace(/\B(?=(\d\d)+$)/g,',')+','+s.slice(-3):s)},rs=n=>'₹'+nf(n);
/* dates are ISO strings, worked out in UTC so no time zone can shift a day */
const D=s=>new Date(s+'T00:00:00Z'),iso=d=>d.toISOString().slice(0,10);
const addD=(s,n)=>{const d=D(s);d.setUTCDate(d.getUTCDate()+n);return iso(d)};
const addM=(s,n)=>{const d=D(s),q=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);d.setUTCDate(Math.min(q,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return iso(d)};
const days=(a,b)=>Math.round((D(b)-D(a))/864e5),okDate=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&!isNaN(D(s))&&s>'1990';
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],WD=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const wday=s=>D(s).getUTCDay(),fd=s=>+s.slice(8)+' '+MON[+s.slice(5,7)-1]+' '+s.slice(0,4),fds=s=>+s.slice(8)+' '+MON[+s.slice(5,7)-1]+' '+s.slice(2,4),fdw=s=>WD[wday(s)].slice(0,3)+', '+fd(s);
const merge=(a,b)=>{const o={...a};for(const k in b){if(b[k]===null)delete o[k];else o[k]=typeof b[k]==='object'&&!Array.isArray(b[k])?merge(o[k]&&typeof o[k]==='object'?o[k]:{},b[k]):b[k]}return o};
const str=(v,n)=>typeof v==='string'?v.slice(0,n):'';
function norm(id,d){const l={id,who:str(d.who,60)||'Vendor',phone:str(d.phone,16).replace(/[^\d+]/g,''),amount:+d.amount,kind:d.kind==='fixed'?'fixed':'rate',rate:+d.rate,start:str(d.start,10),unit:d.unit==='days'?'days':'months',tenure:+d.tenure,every:+d.every,way:['with','interest','end'].includes(d.way)?d.way:'interest',basis:d.basis==='full'?'full':'balance',note:str(d.note,120),closed:okDate(str(d.closed,10))?d.closed:'',made:+d.made||0,wd:null,dates:null,end:'',promise:null};
 if(!okDate(l.start))return null;
 if(l.way!=='end'&&Array.isArray(d.wd)){const w=[...new Set(d.wd.filter(x=>Number.isInteger(x)&&x>=0&&x<7))].sort();if(w.length)l.wd=w}
 if(l.way!=='end'&&Array.isArray(d.dates)){const q=[...new Set(d.dates.filter(x=>okDate(str(x,10))&&x>l.start))].sort().slice(0,400);if(q.length){l.dates=q;l.wd=null;l.unit='days';l.tenure=days(l.start,q[q.length-1])}}
 if(!l.dates&&l.unit==='months'&&l.tenure>0&&okDate(str(d.end,10))&&d.end>l.start)l.end=d.end;
 if(d.promise&&okDate(str(d.promise.due,10))&&okDate(str(d.promise.on,10)))l.promise={due:d.promise.due,on:d.promise.on};
 l.pays=Object.entries(d.pays||{}).filter(([,p])=>p&&+p.amt>0&&okDate(str(p.date,10))).map(([pid,p])=>({pid,amt:+p.amt,date:p.date,to:p.to==='p'?'p':'',ex:p.ex==='p'?'p':'',acc:str(p.acc,60),note:str(p.note,120),via:p.via==='email'?'email':''})).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.pid<b.pid?-1:1);
 return l.amount>0&&l.rate>=0&&Number.isInteger(l.tenure)&&l.tenure>=0&&l.tenure<=3650&&Number.isInteger(l.every)&&l.every>0&&(l.tenure||(l.way!=='with'&&l.kind==='rate'))?l:null}
/* months passed since the start; left-over days count as 1/30 of a month each */
const span=(l,b)=>{if(b<=l.start)return 0;if(l.unit==='days')return days(l.start,b)/30;const x=D(l.start),y=D(b);let m=(y.getUTCFullYear()-x.getUTCFullYear())*12+y.getUTCMonth()-x.getUTCMonth();if(addM(l.start,m)>b)m--;return m+Math.min(days(addM(l.start,m),b)/30,1)};
const at=(l,t)=>l.unit==='days'?addD(l.start,t):addM(l.start,t),U=l=>l.unit==='days'?30:1;
/* a loan can end on a chosen date that is not a whole number of months away */
const endOf=l=>l.end||at(l,l.tenure),lenOf=l=>l.end?span(l,l.end):l.tenure/U(l);
const stepDue=(l,i,prev)=>{if(!l.wd)return at(l,i*l.every);let d=prev;do d=addD(d,1);while(!l.wd.includes(wday(d)));return d};
function dueDates(l){const end=endOf(l);if(l.way==='end')return [end];if(l.dates)return l.dates;const q=[];for(let i=1,d=l.start;;i++){d=stepDue(l,i,d);if(d>=end)break;q.push(d)}q.push(end);return q}
/* a loan with no end date (tenure 0): interest so far, on the principal still held */
function grown(l,on,E=extras(l)){let bal=l.amount,m=0,v=0;const run=d=>{const b=Math.max(span(l,d),m);v+=bal*l.rate/100*(b-m);m=b};for(const e of E)if(e.date<=on){run(e.date);bal=Math.max(0,bal-e.x)}run(on);return {v,bal}}
function openPlan(l,on){const rows=[],E=extras(l),paid=l.pays.reduce((a,p)=>a+p.amt,0)-sumX(E);let got=0;
 if(l.way!=='end')for(let i=1,d=l.start;i<=4000;i++){d=stepDue(l,i,d);const g=grown(l,d,E),it=Math.round(g.v)-got;got+=it;rows.push({date:d,pr:0,it,pay:it,bal:g.bal});if(on?d>on&&(got>paid||!(l.rate>0)||!g.bal):i>=12)break}
 return {rows,extra:E,interest:got,total:l.amount+got,end:'',open:true}}
/* the dates and amounts, given what was paid extra. e.k: the last payment that the extra leaves as it was; every later one is worked out again */
const frame=l=>{const ts=dueDates(l);return {ts,ms:ts.map(d=>span(l,d)),T:lenOf(l)}};
function sched(l,E,{ts,ms,T}){const n=ts.length,rows=[],flat=l.way==='with'&&l.basis==='full';let bal=l.amount,raw=0,got=0,prev=0,B=bal,j=0,q=0;
 for(let i=0;i<n;i++){while(q<E.length&&E[q].k<i){const e=E[q++],m=Math.max(prev,Math.min(span(l,e.on),ms[i]));raw+=(flat?l.amount:bal)*l.rate/100*(m-prev);prev=m;bal-=e.x;B=bal;j=i}
  const m=ms[i],pr=l.way==='with'?Math.round(B*(i-j+1)/(n-j))-Math.round(B*(i-j)/(n-j)):i===n-1?bal:0;
  raw=l.kind==='fixed'?l.rate*m/T:raw+(flat?l.amount:bal)*l.rate/100*(m-prev);const it=Math.round(raw)-got;got+=it;bal-=pr;prev=m;rows.push({date:ts[i],pr,it,pay:pr+it,bal})}
 return rows}
/* a payment first clears what is due (or the next payment, when nothing is due yet); with ex 'p' the rest comes off the principal */
const sumX=E=>E.reduce((a,e)=>a+e.x,0),seenX=new WeakMap();
function extras(l){let E=seenX.get(l);if(E)return E;E=[];seenX.set(l,E);if(!l.pays.some(p=>p.to==='p'||p.ex))return E;let paid=0;const g=l.tenure?frame(l):null;let rows=g&&sched(l,E,g);
 for(const p of l.pays){let x=0,k=-1,on=p.date;
  if(!l.tenure){if(p.to==='p')x=p.amt;else if(p.ex){let need=0;if(l.way==='end'||!(l.rate>0))need=Math.round(grown(l,p.date,E).v)-paid;else for(let i=1,d=l.start;i<=4000;i++){d=stepDue(l,i,d);const w=grown(l,d,E);if(d>p.date&&need>0)break;need=Math.round(w.v)-paid;if(d>p.date&&(need>0||!w.bal))break}x=Math.max(0,Math.min(p.amt-Math.max(0,need),grown(l,p.date,E).bal))}}
  else if(p.ex){let need=0,cum=0;const n=rows.length,held=E.filter(e=>e.k>=-1);
   if(l.way==='end'&&p.date<g.ts[0]){let v=0,b=l.amount,m=0;for(const e of E){const t=span(l,e.on);v+=b*l.rate/100*(t-m);m=t;b-=e.x}const t=span(l,p.date);v=l.kind==='fixed'?l.rate*t/g.T:v+b*l.rate/100*(t-m);need=Math.round(v)-paid}
   else{while(k+1<n&&(rows[k+1].date<=p.date||cum-paid<=0)){k++;cum+=rows[k].pay}need=cum-paid;if(k>=0&&rows[k].date>on)on=rows[k].date}
   const bal=(k<0?l.amount:rows[k].bal)-held.filter(e=>k<0||e.k===k).reduce((a,e)=>a+e.x,0);x=Math.max(0,Math.min(p.amt-Math.max(0,need),bal))}
  paid+=p.amt-x;if(x>0){E.push({pid:p.pid,date:p.date,on,k,x});if(g)rows=sched(l,E,g)}}
 return E}
function plan(l,on){if(!l.tenure)return openPlan(l,on);const E=extras(l),g=frame(l),n=g.ts.length,all=sched(l,E,g),rows=E.length?all.filter((r,i)=>!i||r.pay||all[i-1].bal>0):all,it=all.reduce((a,r)=>a+r.it,0);
 return {rows,extra:E,interest:it,total:l.amount+it,end:g.ts[n-1]}}
/* the schedule with the extra principal payments in their place */
const lines=p=>p.extra&&p.extra.length?[...p.rows,...p.extra.map(e=>({date:e.date,pr:e.x,it:0,pay:e.x,left:0,extra:true}))].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.extra?1:0)-(b.extra?1:0)):p.rows;
/* what closes the loan on a given day: payments clear interest first, then principal */
function settle(l,on){if(!l.tenure){const E=extras(l),g=grown(l,on,E),due=g.v-l.pays.reduce((a,p)=>a+(p.date>on?0:p.amt),0)+sumX(E.filter(e=>e.date<=on));return {bal:g.bal,due,total:Math.max(0,Math.round(g.bal+due))}}
 const T=lenOf(l);let bal=l.amount,due=0,m=0;
 const run=d=>{const b=Math.max(span(l,d),m);if(l.kind==='fixed')due+=l.rate*(Math.min(b,T)-Math.min(m,T))/T;else if(l.way==='with'&&l.basis==='full')due+=l.rate/100*(l.amount*(Math.min(b,T)-Math.min(m,T))+bal*(Math.max(b,T)-Math.max(m,T)));else due+=bal*l.rate/100*(b-m);m=b};
 for(const p of l.pays)if(p.date<=on){run(p.date);const x=Math.min(p.amt,due);due-=x;bal=Math.max(0,bal-(p.amt-x))}run(on);return {bal,due,total:Math.round(bal+due)}}
function status(l,until){const t=today(),p=plan(l,l.closed||until||t),paid=l.pays.reduce((a,x)=>a+x.amt,0),back=sumX(p.extra);let left=paid-back,late=0,next=null,held=l.amount-back;
 p.rows.forEach(r=>{r.got=Math.min(left,r.pay);left-=r.got;r.left=r.pay-r.got;held-=Math.max(0,r.got-r.it);if(r.left>0){if(r.date<t)late+=r.left;if(!next)next=r}});
 const close=settle(l,t);/* show the principal as the schedule has it */if(!p.open&&close.total-held>-.5){close.bal=held;close.due=close.total-held}return {p,paid,back,late,next,rest:p.open?close.total:Math.max(0,p.total-paid),close}}
const plural=(n,u)=>n+' '+(n===1?u.slice(0,-1):u),list=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
const rateT=l=>l.kind==='fixed'?rs(l.rate)+' fixed interest':l.rate+'/- per ₹100 a month';
const daily=l=>l.wd?l.wd.length===7:!l.dates&&l.way!=='end'&&l.unit==='days'&&l.every===1;
const longT=(a,b)=>{let m=0;while(addM(a,m+1)<=b)m++;const r=days(addM(a,m),b);return [m?plural(m,'months'):'',r?plural(r,'days'):''].filter(Boolean).join(' and ')};
const tenT=l=>!l.tenure?'No fixed end date':l.end?longT(l.start,l.end):l.dates?plural(l.dates.length,'chosen dates'):l.unit==='days'&&l.way!=='end'&&l.every!==30&&l.tenure%30===0?plural(l.tenure/30,'months')+' ('+l.tenure+' days)':plural(l.tenure,l.unit);
const perT=l=>l.dates?'on each chosen date':daily(l)?'every day':l.wd?'every '+list(l.wd.map(x=>WD[x])):l.unit==='days'?'every '+l.every+' days':l.every===1?'every month':'every '+l.every+' months';
const cap=s=>s[0].toUpperCase()+s.slice(1),wayT=l=>l.way==='end'?'All together at the end':cap(perT(l))+', '+(l.way==='with'?'with principal':'without principal');
const ab=a=>Math.max(...a)-Math.min(...a)<3;
const typ=a=>[...a].sort((x,y)=>x-y)[a.length>>1];
function say(l,p){const r=p.rows,n=r.length,z=r[n-1];if(p.open)return l.way==='end'?'Nothing to pay until you return the money. Interest grows by '+rs(l.amount*l.rate/100)+' a month.':(l.wd&&!daily(l)?'About ':'')+rs(typ(r.map(x=>x.pay)))+' '+perT(l)+', until you return the principal.';if(n===1)return 'One payment of '+rs(z.pay)+' on '+fd(z.date)+'.';
 const a=r.map(x=>x.pay);if(l.way==='interest')return (n>2&&!ab(a.slice(0,-1))?'About ':'')+rs(typ(a.slice(0,-1)))+' '+perT(l)+', then '+rs(z.pay)+' on '+fd(z.date)+'.';return n+' payments, '+perT(l)+(ab(a)?', of about '+rs(a[0])+'.':l.wd||l.dates?', each between '+rs(Math.min(...a))+' and '+rs(Math.max(...a))+'.':'. The first is '+rs(a[0])+' and the last is '+rs(a[n-1])+'.')}
/* when to email: the app previews with this and the script sends with it */
const ints=(a,lo,hi)=>[...new Set((Array.isArray(a)?a:[]).filter(x=>Number.isInteger(x)&&x>=lo&&x<=hi))].sort((x,y)=>x-y);
const REM={on:true,days:[0,1],reg:'none',wd:[1],md:[1],dates:[],late:false,save:true,hour:7};
function remNorm(o){o=o&&typeof o==='object'?o:{};return {on:o.on===true,days:ints(o.days,0,60),reg:['none','day','week','month','dates'].includes(o.reg)?o.reg:'none',wd:ints(o.wd,0,6),md:ints(o.md,1,31),dates:[...new Set((Array.isArray(o.dates)?o.dates:[]).filter(x=>okDate(str(x,10))))].sort().slice(0,200),late:o.late===true,save:o.save===true,hour:Number.isInteger(o.hour)&&o.hour>=5&&o.hour<=22?o.hour:7}}
const lastDay=t=>days(t.slice(0,7)+'-01',addM(t.slice(0,7)+'-01',1));
const regOn=(c,t)=>c.reg==='day'||(c.reg==='week'&&c.wd.includes(wday(t)))||(c.reg==='month'&&(c.md.includes(+t.slice(8))||(+t.slice(8)===lastDay(t)&&c.md.some(x=>x>lastDay(t)))))||(c.reg==='dates'&&c.dates.includes(t));
const whenT=n=>n<0?'Overdue':n===0?'Due today':n===1?'Due tomorrow':'Due in '+n+' days';
/* payments that belong in the email of day t; daily loans use only the nearest of the chosen days */
function mailFor(ls,c,t){const out=[];if(!c.on)return out;const reg=regOn(c,t),later=t>today();ls.filter(l=>!l.closed).forEach(l=>{const s=status(l,addD(t,61)),a=daily(l)?c.days.slice(0,1):c.days;let first=true,lates=0;
 s.p.rows.forEach(r=>{if(!(r.left>0)||l.pays.some(p=>p.pid==='mail-'+r.date))return;const n=days(t,r.date);let when='';
  if(l.promise&&l.promise.due===r.date&&l.promise.on===t)when='You planned to pay this today';else if(n<0){if(!later&&(c.late||reg)&&lates<3){lates++;when=whenT(n)}}else{if(a.includes(n)||(reg&&first))when=whenT(n);first=false}
  if(when)out.push({l,r,n,when,late:s.late})})});return out}
const nth=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th'),hr12=h=>(h%12||12)+(h<12?' am':' pm'),hourT=h=>'Between '+hr12(h)+' and '+hr12(h+1);
const remText=c=>{const a=[];if(c.days.length)a.push(cap(list(c.days.map(n=>n?plural(n,'days')+' before':'on the day')))+(c.days.length===1&&!c.days[0]?' of':'')+' each payment');const g={day:'every day',week:c.wd.length?'every '+list(c.wd.map(x=>WD[x])):'',month:c.md.length?'on the '+list(c.md.map(nth))+' of each month':'',dates:c.dates.length?'on '+plural(c.dates.length,'chosen dates'):''}[c.reg];if(g)a.push('A list of what is next '+g);if(c.late)a.push('Late payments every day until paid');return a.length?a.join('. ')+'.':'Nothing chosen yet.'};


// ---------- requests from the app ----------
function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Bad request' }); }
  try { return json_(handle_(q)); } catch (x) { return json_({ ok: false, error: String(x && x.message || x) }); }
}
function handle_(q) {
  const P = props_(), set = !!P.getProperty('PIN');
  if (q.action === 'status') return { ok: true, app: 'ln-loan-book', needsSetup: !set, version: SCRIPT_VERSION };
  if (q.action === 'init') {
    return locked_(() => {
      if (P.getProperty('PIN')) return { ok: false, code: 'set', error: 'A PIN is already set. Enter that PIN.' };
      if (!/^\d{6,12}$/.test(String(q.pin || ''))) return { ok: false, error: 'Use 6 to 12 digits for the PIN.' };
      const url = String(q.url || '');
      if (!/^https:\/\/script\.google\.com\/[\w\/.:-]+\/exec$/.test(url)) return { ok: false, error: 'The link must end in /exec.' };
      email_(q.email);
      const salt = Utilities.getUuid();
      P.setProperties({ EMAIL: String(q.email).trim(), URL: url, SECRET: Utilities.getUuid() + Utilities.getUuid(), SALT: salt, PIN: hash_(q.pin, salt), REM: JSON.stringify(REM) });
      trigger_(true);
      return all_();
    });
  }
  if (!set) return { ok: false, code: 'setup', error: 'Finish the setup in the app first.' };
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('fails') || 0);
  if (fails >= 10) return { ok: false, code: 'locked', error: 'Too many wrong PINs. Try again in 10 minutes.' };
  if (hash_(q.pin, P.getProperty('SALT')) !== P.getProperty('PIN')) {
    cache.put('fails', String(fails + 1), 600); Utilities.sleep(500);
    return { ok: false, code: 'pin', error: 'Wrong PIN.' };
  }
  migrate_();
  switch (q.action) {
    case 'pull': return Number(q.ver) === ver_() ? { ok: true, same: true, ver: ver_() } : all_();
    case 'add': {
      let fresh = false;
      const r = locked_(() => { if (!read_()[id_(q.id)]) { put_(q.id, check_(q.id, q.doc)); fresh = true; } trigger_(); return all_(); });
      if (fresh && rem_().on && rem_().save) r.mailed = try_(() => mailLoan_(norm(q.id, q.doc)));
      return r;
    }
    case 'import': {
      let n = 0;
      const r = locked_(() => { const have = read_(); Object.entries(q.docs || {}).forEach(([id, d]) => { if (!have[id_(id)] && norm(id, d)) { put_(id, d); n++; } }); trigger_(); return all_(); });
      if (n && rem_().on && rem_().save) r.mailed = try_(mailAll_);
      return r;
    }
    case 'update': return locked_(() => {
      const old = read_()[id_(q.id)]; if (!old) throw new Error('This loan was deleted on another device.');
      put_(q.id, check_(q.id, merge(old, q.data || {}))); return all_();
    });
    case 'delete': return locked_(() => { drop_(id_(q.id)); return all_(); });
    case 'setEmail': email_(q.email); P.setProperty('EMAIL', String(q.email).trim()); bump_(); return all_();
    case 'setRem': return locked_(() => {
      const c = remNorm(q.cfg), to = String(q.email || '').trim();
      if (c.on || to) email_(to);
      if (to) P.setProperty('EMAIL', to); else P.deleteProperty('EMAIL');
      P.setProperty('REM', JSON.stringify(c)); trigger_(true); bump_(); return all_();
    });
    case 'summary': mailAll_(); return { ok: true };
    case 'test': mailTest_(); return { ok: true };
  }
  return { ok: false, error: 'Unknown action' };
}

// ---------- storage: one row per loan in the "Data" tab ----------
const CHUNK = 45000, PARTS = 4;
function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Data');
  if (!sh) {
    sh = ss.insertSheet('Data');
    sh.getRange(1, 1, 1, PARTS + 2).setValues([['id', 'json', 'json 2', 'json 3', 'json 4', 'updated']]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function rows_() { const sh = sheet_(), n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 1, n - 1, PARTS + 1).getValues(); }
function read_() {
  const o = {};
  rows_().forEach(r => { if (r[0]) try { o[String(r[0])] = JSON.parse(r.slice(1).join('')); } catch (x) {} });
  return o;
}
function put_(id, doc) {
  const s = JSON.stringify(doc);
  if (s.length > CHUNK * PARTS) throw new Error('This loan has too many payments to store.');
  const row = [id]; for (let i = 0; i < PARTS; i++) row.push(s.slice(i * CHUNK, (i + 1) * CHUNK));
  row.push(new Date().toISOString());
  const sh = sheet_(), i = rows_().findIndex(r => String(r[0]) === id);
  const rg = sh.getRange(i < 0 ? sh.getLastRow() + 1 : i + 2, 1, 1, PARTS + 2);
  rg.setNumberFormat('@'); rg.setValues([row]); bump_();
}
function drop_(id) { const i = rows_().findIndex(r => String(r[0]) === id); if (i >= 0) { sheet_().deleteRow(i + 2); bump_(); } }
function check_(id, d) { if (!norm(id, d)) throw new Error('The loan details are not complete.'); return d; }
function id_(v) { const s = String(v || ''); if (!/^[\w-]{1,60}$/.test(s)) throw new Error('Bad loan id'); return s; }
function props_() { return PropertiesService.getScriptProperties(); }
function ver_() { return Number(props_().getProperty('VER') || 0); }
function bump_() { props_().setProperty('VER', String(ver_() + 1)); }
function all_() { return { ok: true, ver: ver_(), loans: read_(), email: props_().getProperty('EMAIL') || '', rem: rem_(), sent: props_().getProperty('SENT') || '', version: SCRIPT_VERSION }; }
function loans_() { return Object.entries(read_()).map(([id, d]) => norm(id, d)).filter(Boolean); }
function locked_(fn) { const k = LockService.getScriptLock(); k.waitLock(20000); try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { k.releaseLock(); } }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function email_(v) { if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(v || '').trim())) throw new Error('Enter one valid email address.'); }
function hash_(v, salt) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + String(v || ''))); }
function sig_(id, due) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + '|' + due, props_().getProperty('SECRET'))).replace(/=+$/, ''); }
function try_(fn) { try { fn(); return true; } catch (x) { console.error(x); return false; } }
function rem_() { const t = props_().getProperty('REM'); return remNorm(t ? JSON.parse(t) : null); }
/* one daily timer while reminders are on, none while they are off */
function trigger_(again) {
  const c = rem_(), mine = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'dailyReminders');
  if (c.on && !again && mine.length) return;
  mine.forEach(t => ScriptApp.deleteTrigger(t));
  if (c.on) ScriptApp.newTrigger('dailyReminders').timeBased().everyDays(1).atHour(c.hour).inTimezone(TZ).create();
}
/* first run after an update from 1.0 or 1.1: forget the old address, stop the old timer and the old buttons */
function migrate_() {
  const P = props_();
  if (!P.getProperty('PIN') || P.getProperty('REM')) return;
  P.setProperties({ REM: JSON.stringify(Object.assign({}, REM, { on: false })), SECRET: Utilities.getUuid() + Utilities.getUuid() });
  P.deleteProperty('EMAIL'); trigger_(true); bump_();
}

// ---------- the daily reminder ----------
function dailyReminders() {
  const k = LockService.getScriptLock(); k.waitLock(20000);
  try {
    const P = props_(), t = today();
    migrate_();
    const c = rem_();
    if (!P.getProperty('PIN') || !c.on || !P.getProperty('EMAIL') || P.getProperty('SENT') === t) return;
    const due = mailFor(loans_(), c, t);
    if (due.length) {
      const sum = due.reduce((a, x) => a + x.r.left, 0);
      const subject = due.length === 1 ? rs(sum) + ' ' + whenT(due[0].n).toLowerCase() + ' to ' + due[0].l.who : due.length + ' loan payments, ' + rs(sum);
      send_(subject, 'Loan payments', due.map(payCard_).join(''), due.map(x => x.when + ': ' + rs(x.r.left) + ' to ' + x.l.who + '\nPaid: ' + link_(x.l.id, x.r.date, 'paid') + '\nWill pay tomorrow: ' + link_(x.l.id, x.r.date, 'later')).join('\n\n'));
    }
    P.setProperty('SENT', t);
  } finally { k.releaseLock(); }
}
function link_(id, due, act) { return props_().getProperty('URL') + '?l=' + encodeURIComponent(id) + '&d=' + due + '&a=' + act + '&t=' + sig_(id, due); }

// ---------- email look (NeoPOP) ----------
const FONT = 'font-family:Urbanist,Arial,sans-serif;';
function btn_(href, text, bg, edge) { return '<a href="' + esc(href) + '" style="' + FONT + 'display:block;background:' + bg + ';color:#0d0d0d;font-weight:800;font-size:16px;text-align:center;text-decoration:none;padding:14px 8px;border:1px solid #0d0d0d;border-right:4px solid ' + edge + ';border-bottom:4px solid ' + edge + '">' + text + '</a>'; }
function line_(a, b) { return '<tr><td style="' + FONT + 'padding:7px 0;border-top:1px solid #ddd;color:#5c5c5c;font-size:15px">' + esc(a) + '</td><td align="right" style="' + FONT + 'padding:7px 0;border-top:1px solid #ddd;font-weight:700;font-size:15px;color:#0d0d0d">' + esc(b) + '</td></tr>'; }
function box_(head, colour, inner) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #0d0d0d;border-right:4px solid #0d0d0d;border-bottom:4px solid #0d0d0d;margin:0 0 20px"><tr><td style="' + FONT + 'background:' + colour + ';color:#0d0d0d;font-weight:800;font-size:17px;padding:11px 16px;border-bottom:1px solid #0d0d0d">' + esc(head) + '</td></tr><tr><td style="' + FONT + 'padding:16px;color:#0d0d0d;font-size:15px;line-height:1.5">' + inner + '</td></tr></table>'; }
function table_(rows) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table>'; }
function payCard_(x) {
  const l = x.l, r = x.r;
  return box_(x.when + ': ' + l.who, x.n > 0 ? '#7ad7ff' : x.n < 0 ? '#ff9ad5' : '#ffb057',
    '<div style="font-size:38px;font-weight:800;line-height:1.1;margin-bottom:12px">' + rs(r.left) + '</div>' +
    table_(line_('Due date', fdw(r.date)) + (l.phone ? line_('Mobile', l.phone) : '') + line_('Loan', rs(l.amount) + ' at ' + rateT(l)) + (x.late ? line_('Overdue on this loan', rs(x.late)) : '')) +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px"><tr><td width="49%" valign="top">' + btn_(link_(l.id, r.date, 'paid'), 'Paid', '#06c270', '#03683c') + '</td><td width="2%"></td><td width="49%" valign="top">' + btn_(link_(l.id, r.date, 'later'), 'Will pay tomorrow', '#ffffff', '#0d0d0d') + '</td></tr></table>');
}
function send_(subject, title, body, plain) {
  if (!props_().getProperty('EMAIL')) throw new Error('Enter an email address for reminders first.');
  MailApp.sendEmail({ to: props_().getProperty('EMAIL'), subject: subject, name: 'Loan Return Book', body: plain + '\n\nOpen the app: ' + APP_URL,
    htmlBody: '<div style="background:#f3f3f3;padding:20px 10px"><div style="max-width:560px;margin:0 auto"><div style="' + FONT + 'background:#e5fe40;color:#0d0d0d;border:1px solid #0d0d0d;padding:16px;font-size:24px;font-weight:800;margin-bottom:20px">' + esc(title) + '</div>' + body + btn_(APP_URL + '#dashboard', 'Open the app', '#e5fe40', '#0d0d0d') + '</div></div>' });
}
function dates_(rows) { return table_(rows.slice(0, 12).map(r => line_(fdw(r.date), rs(r.left > 0 ? r.left : r.pay))).join('')) + (rows.length > 12 ? '<p style="margin:10px 0 0">And ' + (rows.length - 12) + ' more, listed in the app.</p>' : ''); }
function mailLoan_(l) {
  const s = status(l), p = s.p, open = p.open, up = p.rows.filter(r => r.left > 0);
  const facts = [['Amount taken', rs(l.amount) + ' on ' + fd(l.start)]].concat(l.phone ? [['Mobile', l.phone]] : [], [['Interest', rateT(l)], ['Repaying', wayT(l)], ['Kept for', tenT(l)]], open ? [] : [['Total interest', rs(p.interest)], ['Total to return', rs(p.total)], ['Last date', fd(p.end)]], l.note ? [['Used for', l.note]] : []);
  const when = !s.next && !open ? 'Nothing is left to pay.' : !s.next ? 'This loan has no set payment dates, so there are no reminders for it.' : daily(l) ? 'You get a reminder for each day.' : 'Your reminders: ' + remText(rem_());
  send_('Loan saved: ' + rs(l.amount) + ' from ' + l.who, 'Loan saved', box_(l.who, '#ff9ad5', table_(facts.map(f => line_(f[0], f[1])).join('')) + '<p style="margin:14px 0 0;font-weight:700">' + esc(say(l, p)) + '</p>') +
    (up.length ? box_('Payment dates', '#5fe3a1', dates_(up)) : '') + '<p style="' + FONT + 'font-size:15px;color:#0d0d0d">' + when + '</p>',
    'Loan from ' + l.who + '\n' + facts.map(f => f[0] + ': ' + f[1]).join('\n') + '\n' + say(l, p) + '\n' + when);
}
function mailAll_() {
  const S = loans_().filter(l => !l.closed).map(l => ({ l, s: status(l) })), owe = S.reduce((a, x) => a + x.s.close.total, 0);
  const row = x => [['Amount taken', rs(x.l.amount) + ' on ' + fd(x.l.start)], ['Paid so far', rs(x.s.paid)], ['Next payment', x.s.next ? rs(x.s.next.left) + ' on ' + fd(x.s.next.date) : 'None']].concat(x.s.late ? [['Overdue', rs(x.s.late)]] : [], [['To close today', rs(x.s.close.total)]]);
  send_('Loan summary: ' + rs(owe) + ' to clear everything today', 'Loan summary, ' + fd(today()), '<div style="' + FONT + 'background:#6a35ff;color:#fff;padding:18px;margin-bottom:20px"><div style="font-size:15px">To clear every loan today</div><div style="font-size:38px;font-weight:800;line-height:1.15">' + rs(owe) + '</div></div>' +
    (S.map(x => box_(x.l.who, '#ff9ad5', table_(row(x).map(f => line_(f[0], f[1])).join('')))).join('') || '<p style="' + FONT + 'color:#0d0d0d">There are no open loans.</p>'),
    S.map(x => x.l.who + '\n' + row(x).map(f => f[0] + ': ' + f[1]).join('\n')).join('\n\n') || 'There are no open loans.');
}
function mailTest_() { send_('Loan reminders are working', 'Test email', box_('It works', '#5fe3a1', esc('Payment reminders will come to this address. ' + hourT(rem_().hour) + '. ' + remText(rem_()))), 'Payment reminders will come to this address.'); }

// ---------- the Paid and Will pay tomorrow buttons ----------
function doGet(e) {
  const q = e && e.parameter || {};
  if (!q.l) return ContentService.createTextOutput('Loan Return Book reminders are running.');
  const arg = JSON.stringify({ l: String(q.l), d: String(q.d), a: String(q.a), t: String(q.t) }).replace(/</g, '\\u003c');
  // The page records the answer itself, so mail scanners that only open links change nothing
  return HtmlService.createHtmlOutput('<style>body{margin:0;background:#e5fe40;color:#0d0d0d;font:500 17px/1.5 Urbanist,Arial,sans-serif;display:grid;place-items:center;min-height:100vh}main{box-sizing:border-box;width:min(420px,calc(100% - 32px));background:#fff;border:1px solid #0d0d0d;box-shadow:5px 5px 0 #0d0d0d;padding:26px;text-align:center}h1{font-size:28px;line-height:1.15;margin:0 0 8px}button,a{display:block;box-sizing:border-box;width:100%;margin-top:14px;padding:14px;border:1px solid #0d0d0d;background:#fff;color:#0d0d0d;font:800 16px Arial,sans-serif;text-decoration:none;box-shadow:3px 3px 0 #0d0d0d;cursor:pointer}a{background:#06c270}[hidden]{display:none}</style>' +
    '<main><h1 id="h">Saving…</h1><p id="p">One moment.</p><button id="u" hidden>Undo</button><a href="' + APP_URL + '#loans" target="_top">Open the app</a></main>' +
    '<script>var q=' + arg + ';function go(x){google.script.run.withSuccessHandler(function(r){h.textContent=r.title;p.textContent=r.text;u.hidden=!r.undo}).withFailureHandler(function(){h.textContent="Not saved";p.textContent="Please open the email and press the button again."}).mailAct(x)}var h=document.getElementById("h"),p=document.getElementById("p"),u=document.getElementById("u");u.onclick=function(){u.hidden=true;h.textContent="Undoing…";go({l:q.l,d:q.d,a:"undo-"+q.a,t:q.t})};go(q)</script>')
    .setTitle('Loan Return Book').addMetaTag('viewport', 'width=device-width,initial-scale=1');
}
function mailAct(q) {
  const id = String(q && q.l || ''), due = String(q && q.d || ''), act = String(q && q.a || '');
  if (!props_().getProperty('SECRET') || !okDate(due) || String(q.t) !== sig_(id, due)) return { title: 'This link does not work', text: 'Open the latest reminder email, or use the app.' };
  return locked_(() => {
    const doc = read_()[id], l = doc && norm(id, doc);
    if (!l) return { title: 'Loan not found', text: 'It may have been deleted in the app.' };
    const pid = 'mail-' + due, had = l.pays.find(p => p.pid === pid), save = d => put_(id, check_(id, merge(doc, d)));
    if (act === 'undo-paid') { if (had) save({ pays: { [pid]: null }, closed: '' }); return { title: 'Undone', text: 'The payment to ' + l.who + ' is not marked as paid.' }; }
    if (act === 'undo-later') { save({ promise: null }); return { title: 'Undone', text: 'The payment is still due on ' + fd(due) + '.' }; }
    const r = status(l, due).p.rows.find(x => x.date === due);
    if (had) return { title: 'Already marked as paid', text: rs(had.amt) + ' to ' + l.who + ', on ' + fd(had.date) + '.', undo: act === 'paid' };
    if (l.closed || !r || r.left <= 0) return { title: 'Nothing left to pay', text: 'The app already has this payment to ' + l.who + '.' };
    if (act === 'later') { const on = addD(today(), 1); save({ promise: { due: due, on: on } }); return { title: 'OK, tomorrow', text: 'A new reminder for ' + rs(r.left) + ' to ' + l.who + ' will come on ' + fdw(on) + '.', undo: true }; }
    if (act !== 'paid') return { title: 'This link does not work', text: 'Open the latest reminder email, or use the app.' };
    const pay = { pays: { [pid]: { amt: r.left, date: today(), to: '', via: 'email' } }, promise: null };
    if (l.tenure && status(norm(id, merge(doc, pay))).rest <= 0) pay.closed = today();
    save(pay);
    return { title: 'Marked as paid', text: rs(r.left) + ' to ' + l.who + '. ' + (pay.closed ? 'That was the last payment, so the loan is closed.' : 'The app is updated.'), undo: true };
  });
}
