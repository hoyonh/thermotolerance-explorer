import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=process.env.THERMO_TEST_URL||'http://127.0.0.1:8874/',reports=[];
mkdirSync(new URL('artifacts/landscape/',import.meta.url),{recursive:true});
for(const [engine,type,opts]of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
 const browser=await type.launch(opts),page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true}),r={engine,checks:[],dimensions:[]};reports.push(r);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 const check=(name,ok)=>{assert.ok(ok,name);r.checks.push(name);};
 const ready=()=>page.waitForFunction(()=>thermo?.view?.ok&&thermo.glossary?.configs?.length&&document.querySelector('#curve_container svg'));
 const rotate=async(width,height)=>{await page.setViewportSize({width,height});await page.waitForTimeout(350);await ready();};
 const snapshot=()=>page.evaluate(async()=>{const {quickComparisons}=await import('./js/quick-comparison.js');return JSON.stringify({settings:thermo.settings,summary:thermo.view.summary,ids:thermo.view.data.map(r=>r.observation_id),comparisons:quickComparisons(thermo.view)});});
 const textFits=()=>page.locator('#curve_container svg').evaluate(svg=>{const b=svg.getBoundingClientRect();return [...svg.querySelectorAll('text')].every(e=>{const r=e.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1;});});
 const xFits=()=>page.locator('#curve_container circle.mark').evaluateAll(es=>es.every(e=>{const b=e.closest('g[clip-path]')?.querySelector('clipPath rect');if(!b)return true;const x=+b.getAttribute('x'),w=+b.getAttribute('width'),cx=+e.getAttribute('cx'),radius=+e.getAttribute('r');return cx-radius>=x-.05&&cx+radius<=x+w+.05;}));
 const apply=async p=>{await page.evaluate(p=>{Object.assign(thermo.settings,p);thermo.syncAll();thermo.update();},p);await page.waitForTimeout(120);await ready();};
 const scrollPlot=()=>page.locator('#curve_container').evaluate(e=>e.scrollIntoView({block:'start'}));
 try{
  await page.goto(base);await ready();const original=await snapshot();
  const portrait=await page.locator('#curve_container svg').boundingBox();check('portrait dimensions retain the previous layout',portrait.width===336&&portrait.height===381);
  for(const [width,height]of [[844,390],[844,300],[667,375],[568,320],[932,430]]){
   // Begin each measurement in portrait so each viewport represents a fresh rotation.
   await rotate(390,844);await rotate(width,height);await scrollPlot();await page.waitForTimeout(80);
   const m=await page.evaluate(()=>{const s=document.querySelector('#curve_container svg').getBoundingClientRect(),b=document.querySelector('#filter-bar').getBoundingClientRect();return{svg:{x:s.x,y:s.y,w:s.width,h:s.height,bottom:s.bottom},bar:{h:b.height,bottom:b.bottom},caption:document.querySelector('.topbar p').getBoundingClientRect().height};});r.dimensions.push({width,height,...m});
   check(`${width}x${height}: whole figure fits below the sticky controls`,m.svg.y>=m.bar.bottom-1&&m.svg.bottom<=height+1&&m.svg.h<482);
   check(`${width}x${height}: chart uses the available width`,m.svg.w>=width-60);
   check(`${width}x${height}: labels and titles remain complete`,await textFits());
   check(`${width}x${height}: data clouds retain their full x margins`,await xFits());
   check(`${width}x${height}: data, statistics and settings are identical`,await snapshot()===original);
   check(`${width}x${height}: no page overflow`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:new URL(`artifacts/landscape/${engine}-${width}-${height}.png`,import.meta.url).pathname});
  }
  await rotate(844,390);await scrollPlot();await page.locator('#curve_container .mark').last().tap();
  await page.evaluate(()=>{window.landscapeSvg=document.querySelector('#curve_container svg');window.landscapeSelection=thermo.selected;window.landscapeHeight=+landscapeSvg.getAttribute('height');});
  await rotate(844,370);
  check('browser-bar height changes preserve the SVG and selected point',await page.evaluate(()=>landscapeSvg===document.querySelector('#curve_container svg')&&thermo.selected===landscapeSelection&&!document.querySelector('#point-card').hidden));
  await page.locator('#point-card-close').tap();await apply({p_method:'firth'});
  check('later method updates do not reshape the figure after browser bars change',await page.evaluate(()=>+document.querySelector('#curve_container svg').getAttribute('height')===landscapeHeight));
  await apply({p_method:'quasi_floor'});
  await rotate(390,844);check('portrait size returns after rotation',await page.locator('#curve_container svg').evaluate(e=>+e.getAttribute('width')===336&&+e.getAttribute('height')===381));
  await rotate(844,390);await scrollPlot();
  const dl=page.waitForEvent('download');await page.locator('#plot-svg').click();const file=new URL(`artifacts/landscape/${engine}-figure.svg`,import.meta.url).pathname;await(await dl).saveAs(file);const svg=readFileSync(file,'utf8');
  const exported=/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg),display=await page.locator('#curve_container svg').boundingBox();
  check('landscape export retains the full-size plot, caption and axes',svg.includes('Heat exposure (hours)')&&svg.includes('Survival (%)')&&+exported[1]===display.width&&+exported[2]>display.height&&+exported[2]-display.height<150);
  check('landscape export retains every displayed observation and mean',(svg.match(/class="mark"/g)||[]).length===await page.locator('#curve_container .mark').count());
  await apply({sources:['SKKU','JHU'],bacteria:['OP50-1','OP50']});
  check('multiple source panels still use one column',await page.locator('#curve_container clipPath rect').evaluateAll(es=>es.length===2&&new Set(es.map(e=>e.getAttribute('x'))).size===1));
  check('multiple panels preserve full labels',await textFits());
  await apply({sources:['SKKU'],bacteria:['OP50-1']});
  await page.locator('#file-SKKU').setInputFiles(process.env.THERMO_TEST_CSV||fileURLToPath(new URL('../../data/Lithgow_SKKU_ldh.csv',import.meta.url)));await page.waitForFunction(()=>thermo.files.SKKU?.name==='Lithgow_SKKU_ldh.csv'&&thermo.view?.ok);
  const latest=await snapshot();await rotate(390,844);await rotate(844,390);
  check('latest larger dataset retains every observation in landscape',await snapshot()===latest&&await page.locator('#curve_container circle.mark:not([data-k^="mean::"])').count()===await page.evaluate(()=>thermo.view.data.length));
  check('latest larger dataset keeps every point within the x margins',await xFits());
  await scrollPlot();await page.screenshot({path:new URL(`artifacts/landscape/${engine}-latest.png`,import.meta.url).pathname});
  const desktop=await browser.newPage({viewport:{width:1440,height:900}});await desktop.goto(base);await desktop.waitForFunction(()=>thermo?.view?.ok&&document.querySelector('#curve_container svg'));check('desktop retains its original plot size',await desktop.locator('#curve_container svg').evaluate(e=>+e.getAttribute('width')===990&&+e.getAttribute('height')===482));await desktop.close();
  check('no uncaught browser errors',errors.length===0);r.result='PASS';
 }catch(e){r.result='FAIL';r.error=e.stack;console.error(engine,e);await page.screenshot({path:new URL(`artifacts/landscape/${engine}-failure.png`,import.meta.url).pathname}).catch(()=>{});}finally{await browser.close();}
}
writeFileSync(new URL('artifacts/landscape-browser.json',import.meta.url),JSON.stringify({base,reports},null,2));for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks)`);if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
