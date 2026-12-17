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
