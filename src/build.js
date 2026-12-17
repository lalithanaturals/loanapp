// node src/build.js : puts src/core.js into index.html and LoanBook-AppsScript.gs
const fs=require('fs'),p=require('path'),r=f=>fs.readFileSync(p.join(__dirname,f),'utf8'),w=(f,s)=>fs.writeFileSync(p.join(__dirname,'..',f),s);
const core=r('core.js');
w('LoanBook-AppsScript.gs',r('script.gs').replace('//CORE//',()=>core));
const icons=JSON.parse(r('icons.json'));
w('index.html',r('page.html').replace('//CORE//',()=>core).replace('//THEME//',()=>r('theme.js').trim()).replace('//DESIGN//',()=>r('design.js').trim()).replace('/*LOOKCSS*/',()=>r('look.css').trim()).replace('<!--ICONS-->',()=>'<svg hidden>'+Object.entries(icons).map(([k,d])=>'<symbol id="i-'+k+'" viewBox="0 0 24 24">'+d+'</symbol>').join('')+'</svg>').replace(/\{\{([\w-]+)\}\}/g,(m,n)=>{if(!icons[n])throw Error('icon '+n);return '<svg class="ic" aria-hidden="true"><use href="#i-'+n+'"/></svg>'}));
