import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {quickComparisons} from '../dist/js/quick-comparison.js';
const base=process.env.THERMO_TEST_URL||'http://127.0.0.1:8874/',reports=[];
mkdirSync(new URL('artifacts/quick/',import.meta.url),{recursive:true});
for(const [engine,type,options]of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
 const browser=await type.launch(options),page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true}),r={engine,checks:[]};reports.push(r);page.setDefaultTimeout(15000);
 const check=(name,ok)=>{assert.ok(ok,name);r.checks.push(name);};const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const ready=async()=>{await page.waitForFunction(()=>window.thermo?.view?.ok&&window.thermo.glossary?.configs?.length&&document.querySelector('#curve_container svg'));};
 const settle=async action=>{await action();await page.waitForTimeout(120);await ready();};
 const apply=async patch=>settle(()=>page.evaluate(patch=>{Object.assign(thermo.settings,patch);thermo.syncAll();thermo.update();},patch));
 const snapshot=()=>page.evaluate(()=>({summary:thermo.view.summary,ids:thermo.view.data.map(z=>z.observation_id),settings:thermo.settings}));
 const shot=name=>page.screenshot({path:new URL(`artifacts/quick/${engine}-${name}.png`,import.meta.url).pathname,fullPage:true});
 try{
  await page.goto(base);await ready();const original=await snapshot();
  const defaults=await page.locator('#quick-comparison').innerText();
  check('opening comparison is automatically shown',await page.locator('#quick-comparison').isVisible()&&await page.locator('.quick-time').count()===4);
  check('default view has compact stars, plate counts and effect, without raw P values',defaults.includes('***')&&defaults.includes('plates')&&defaults.includes('pp')&&!defaults.includes('P <')&&!defaults.includes('dispersion'));
  check('details start collapsed',await page.locator('#comparison-details').evaluate(e=>!e.open));
  check('optional method selector stays hidden initially',await page.locator('#comparison-method').isHidden()&&await page.locator('#comparison-method option').count()===7); // original grouping/time-period menus are retained
  for(const [width,height]of [[320,568],[390,844],[430,932],[844,390],[1440,900]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(250);
   check(`${width}: summary and page fit screen`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#quick-comparison').scrollWidth<=document.querySelector('#quick-comparison').clientWidth));
   check(`${width}: comparison follows the plot`,await page.evaluate(()=>{const q=document.querySelector('#quick-comparison').getBoundingClientRect(),p=document.querySelector('#curve_container').getBoundingClientRect();return q.top>=p.bottom-1&&q.top-p.bottom<35;}));
   check(`${width}: summary numbers do not change on rotation`,JSON.stringify((await snapshot()).summary)===JSON.stringify(original.summary));
   if([390,1440].includes(width))await shot(String(width));
  }
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);await page.locator('#comparison-details > summary').click();
  check('details retain short method and unpaired-date scope',await page.locator('#comparison-details').innerText().then(s=>s.includes('dispersion ≥ 1')&&s.includes('Tests do not adjust for assay date')&&s.includes('percentage points')&&!s.includes('residual df')&&!s.includes('stop collecting')));
  check('details use a compact table with shared-date coverage',await page.locator('.quick-values tbody tr').count()===4&&await page.locator('.quick-shared').count()===4);
  const downloadPromise=page.waitForEvent('download');await page.locator('#export-comparison').click();const download=await downloadPromise;const file=new URL(`artifacts/quick/${engine}-comparisons.csv`,import.meta.url).pathname;await download.saveAs(file);const csv=readFileSync(file,'utf8');check('download includes exact P values and contributor identities',csv.includes('p_value')&&csv.includes('reference_observation_ids')&&csv.includes('SKKU:'));
  await page.locator('#comparison-details > summary').click();
  await page.evaluate(()=>{thermo.selected=null;});const firstID=original.ids[0];await apply({excluded:[firstID]});
  check('manual exclusion updates the actual contributing rows',await page.evaluate(id=>!thermo.view.data.some(z=>z.observation_id===id),firstID));
  const after=await page.evaluate(()=>({n:thermo.view.data.length,text:document.querySelector('#quick-comparison').innerText}));check('manual exclusion refreshes the compact readout',after.n===original.ids.length-1&&after.text!==defaults);
  await apply({excluded:[]});check('restoring exclusion restores original summaries',JSON.stringify((await snapshot()).summary)===JSON.stringify(original.summary));
  await apply({unit:'run'});check('existing run-weighted means still work',await page.evaluate(()=>thermo.view.summary.every(z=>z.unit==='run')));await apply({unit:'plate'});
  await apply({genotype:['wild type','sma-9(wk55)','daf-1(m40)']});check('three groups do not trigger arbitrary pairwise tests',await page.locator('#quick-comparison').isHidden());
  await apply({genotype:['wild type','sma-9(wk55)'],config:[],sync:[]});
  check('mixed conditions have one explanation immediately above the tiles',await page.locator('#quick-comparison').innerText().then(t=>!t.includes('***')&&!t.includes('See details')&&(t.match(/Separate config, sync with filters or panels before testing\./g)||[]).length===1));
  check('every measured duration remains visible, including the extra duration',await page.locator('.quick-time').count()>=5&&await page.locator('.quick-hour').allTextContents().then(t=>t.includes('3.16 h')));
  for(const [width,height]of [[320,568],[390,844],[844,390],[1440,900]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(150);
   check(`${width}: a wrapped last tile has the same width as the others`,await page.locator('.quick-time').evaluateAll(es=>{const widths=es.map(e=>e.getBoundingClientRect().width);return Math.max(...widths)-Math.min(...widths)<1;}));
   check(`${width}: the extra duration does not cause horizontal overflow`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(width===390)await shot('mixed-conditions');
  }
  await page.setViewportSize({width:390,height:844});await page.locator('#comparison-details > summary').click();
  check('mixed-condition details do not repeat the panel explanation at every duration',await page.locator('#comparison-details').innerText().then(t=>!t.includes('Separate config, sync')&&!t.includes('See details')));
  await page.locator('#comparison-details > summary').click();
  await apply({config:['standard'],sync:['standard'],sources:['SKKU','JHU'],bacteria:['OP50-1','OP50']});check('two laboratories retain separate comparison blocks',await page.locator('.quick-panel-title').count()===2&&await page.locator('.quick-panel-title').allTextContents().then(x=>x.some(t=>t.includes('SKKU'))&&x.some(t=>t.includes('JHU'))));
  const v=await page.evaluate(()=>thermo.view),model=quickComparisons(v);check('every result has exactly one source',model.every(x=>!x.source.includes(';')));
  check('a panel with no comparison group becomes one short message',await page.locator('.quick-panel-message').allTextContents().then(t=>t.length===1&&t[0]==='JHU: sma-9(wk55) not in the selected data.')&&await page.locator('.quick-time').count()===4&&!(await page.locator('#quick-comparison').innerText()).includes('Not measured'));
  await page.locator('#comparison-details > summary').click();
  check('the empty laboratory does not produce placeholder detail rows',await page.locator('.quick-values caption').allTextContents().then(t=>t.length===1&&t[0]==='SKKU'));
  const allResultsDownload=page.waitForEvent('download');await page.locator('#export-comparison').click();const allResultsFile=new URL(`artifacts/quick/${engine}-two-labs.csv`,import.meta.url).pathname;await(await allResultsDownload).saveAs(allResultsFile);
  check('the full-results CSV still includes unavailable laboratory results',readFileSync(allResultsFile,'utf8').includes('JHU')&&readFileSync(allResultsFile,'utf8').includes('SKKU'));
  await page.locator('#comparison-details > summary').click();await shot('two-labs');
  await apply({sources:['SKKU'],bacteria:['OP50-1'],genotype:['wild type','sma-9(wk55)']});
  await page.evaluate(()=>{thermo.settings.dates=['2099-01-01','2099-01-02'];thermo.update();});await page.waitForTimeout(200);check('empty selection clears stale comparison results',await page.locator('#quick-comparison').isHidden());
  check('no uncaught JavaScript errors',errors.length===0);r.result='PASS';
 }catch(e){r.result='FAIL';r.error=e.stack;console.error(engine,e);await shot('failure').catch(()=>{});}finally{await browser.close();}
}
writeFileSync(new URL('artifacts/quick-browser.json',import.meta.url),JSON.stringify({base,reports},null,2)+'\n');for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks)`);if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
