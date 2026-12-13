// Regression: the largest offset clouds must fit inside the actual SVG clip rectangles.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=process.env.THERMO_TEST_URL||'http://127.0.0.1:8874/',reports=[];
mkdirSync(new URL('artifacts/margins/',import.meta.url),{recursive:true});
for(const [engine,type,options] of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
 const browser=await type.launch(options),page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),report={engine,checks:[]};reports.push(report);page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const check=(name,ok)=>{assert.ok(ok,name);report.checks.push(name);};
 const ready=()=>page.waitForFunction(()=>thermo?.view?.ok&&document.querySelector('#curve_container svg'));
 const apply=async patch=>{await page.evaluate(p=>{Object.assign(thermo.settings,p);thermo.syncAll();thermo.update();},patch);await page.waitForTimeout(150);await ready();};
 const clipping=()=>page.locator('#curve_container circle.mark').evaluateAll(es=>({total:es.length,clipped:es.filter(e=>{const box=e.closest('g[clip-path]')?.querySelector('clipPath rect');if(!box)return false;const x=+box.getAttribute('x'),w=+box.getAttribute('width'),cx=+e.getAttribute('cx'),r=+e.getAttribute('r');return cx-r<x-.05||cx+r>x+w+.05;}).map(e=>e.getAttribute('data-k'))}));
 try{
  await page.goto(base);await ready();
  const formats=await page.evaluate(async()=>{const {formatComparisonP:f}=await import('./js/view-quick-comparison.js');return [.0108942,.0913,.00383706,.753196,.0000123456,.04996,.0099996,.00099996,.000000123,1,0,null].map(f);});
  check('P values use three significant digits and scientific notation without reporting cutoffs',JSON.stringify(formats)===JSON.stringify(['0.0109','0.0913','0.00384','0.753','1.23e-5','0.05','0.01','0.001','1.23e-7','1','0 (limit)','unavailable']));
  await page.locator('#file-SKKU').setInputFiles(process.env.THERMO_TEST_CSV||fileURLToPath(new URL('../../data/Lithgow_SKKU_ldh.csv',import.meta.url)));
  await page.waitForFunction(()=>thermo.files.SKKU?.name==='Lithgow_SKKU_ldh.csv'&&thermo.view?.ok);await page.waitForTimeout(200);
  await apply({sources:['SKKU'],genotype:['wild type','sma-9(wk55)'],strain:[],culture:['20°C'],bacteria:['OP50-1'],config:['standard'],sync:['standard'],hours:[2,3.5],mode:'points',group:'genotype',facet:'none'});
  const snapshot=await page.evaluate(()=>JSON.stringify(thermo.view.summary));
  report.observations=await page.evaluate(()=>thermo.view.data.length);check('recent larger dataset is actually loaded',report.observations>130);
  const oldCut=await page.evaluate(async()=>{const {pointOffset,hourSpacing}=await import('./js/plots.js'),v=thermo.view,h=v.dec.rows.map(r=>r.hours),lo=Math.min(...h),hi=Math.max(...h),pad=((hi-lo)||1)*.05;return v.dec.rows.filter(r=>{const x=r.hours+pointOffset(r.observation_id,v.order.indexOf(r.curve),v.order.length,hourSpacing(h));return x<lo-pad||x>hi+pad;}).length;});report.old_padding_clipped_centres=oldCut;check('test reproduces old clipping on the latest dataset',oldCut>0);
  for(const [width,height]of [[320,568],[390,844],[844,390],[1440,900]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(250);const geometry=await clipping();
   check(`${width}: all observation and mean circles fit the x clip`,geometry.total>report.observations&&geometry.clipped.length===0);
   check(`${width}: every selected observation is still drawn`,await page.locator('#curve_container circle.mark:not([data-k^="mean::"])').count()===report.observations);
   check(`${width}: summaries remain identical`,await page.evaluate(()=>JSON.stringify(thermo.view.summary))===snapshot);
   check(`${width}: page stays inside viewport`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  for(const mode of ['mean','replicates','both']){await apply({mode});check(`${mode}: circles remain inside the x clip`,(await clipping()).clipped.length===0);}
  await apply({mode:'points',hours:[3,3]});check('a single heat duration also keeps the full offset cloud visible',(await clipping()).clipped.length===0);
  await apply({hours:[2,3.5],genotype:['wild type','sma-9(wk55)','daf-1(m40)']});check('three-group plots also retain edge observations',(await clipping()).clipped.length===0);
  await apply({genotype:['wild type','sma-9(wk55)']});await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);await page.locator('#comparison-details > summary').click();
  const text=await page.locator('#comparison-details').innerText();check('details omit the unsolicited sentence and residual degrees of freedom',!text.includes('stop collecting')&&!text.includes('residual df')&&!text.includes('No alternative method'));
  check('details retain dates and shared-date counts',await page.locator('.quick-values').count()===1&&await page.locator('.quick-shared').count()===4);
  check('short details table fits phone width',await page.locator('#comparison-details').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await page.locator('#quick-comparison').scrollIntoViewIfNeeded();await page.screenshot({path:new URL(`artifacts/margins/${engine}-details.png`,import.meta.url).pathname});
  await page.locator('#comparison-details > summary').click();await page.locator('#curve_container').scrollIntoViewIfNeeded();await page.screenshot({path:new URL(`artifacts/margins/${engine}-plot.png`,import.meta.url).pathname});
  for(const genotype of [['wild type','sma-9(wk55)'],['sma-6(wk7)','sma-6(wk7); rbm-17(ldh101)'],['sma-6(wk7)','sma-6(wk7); rbm-17(ok2027)']]){
   await apply({genotype});
   const comparison=await page.evaluate(async()=>{const {quickComparisons}=await import('./js/quick-comparison.js');return quickComparisons(thermo.view);});
   check(`${genotype.join(' vs ')}: every heat duration has a calculated comparison`,comparison.length===4&&comparison.every(r=>r.status==='available'&&Number.isFinite(r.p_value)));
   check(`${genotype.join(' vs ')}: separate plates at the same duration all appear in plate counts`,comparison.every(r=>r.reference_plates===r.reference_observations&&r.comparison_plates===r.comparison_observations));
   check(`${genotype.join(' vs ')}: no repeated-plate warning is displayed`,!(await page.locator('#quick-comparison').innerText()).includes('Repeated records'));
  }
  check('no uncaught browser errors',errors.length===0);report.result='PASS';
 }catch(e){report.result='FAIL';report.error=e.stack;console.error(engine,e);await page.screenshot({path:new URL(`artifacts/margins/${engine}-failure.png`,import.meta.url).pathname}).catch(()=>{});}finally{await browser.close();}
}
writeFileSync(new URL('artifacts/plot-margins.json',import.meta.url),JSON.stringify({base,reports},null,2)+'\n');for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks; ${r.observations} observations, ${r.old_padding_clipped_centres} previously outside x limits)`);if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
