import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=process.env.THERMO_TEST_URL||'http://127.0.0.1:8874/',reports=[];
mkdirSync(new URL('artifacts/methods/',import.meta.url),{recursive:true});
for(const [engine,type,opts]of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
 const browser=await type.launch(opts),page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true}),r={engine,checks:[]};reports.push(r);page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const check=(name,ok)=>{assert.ok(ok,name);r.checks.push(name);};
 const ready=()=>page.waitForFunction(()=>thermo?.view?.ok&&thermo.glossary?.configs?.length&&document.querySelector('#curve_container svg'));
 const apply=async p=>{await page.evaluate(p=>{Object.assign(thermo.settings,p);thermo.syncAll();thermo.update();},p);await page.waitForTimeout(150);await ready();};
 const stable=()=>page.evaluate(()=>JSON.stringify({summary:thermo.view.summary,ids:thermo.view.data.map(r=>r.observation_id)}));
 const results=()=>page.evaluate(async()=>{const {quickComparisons}=await import('./js/quick-comparison.js');return quickComparisons(thermo.view).map(({job,...r})=>r);});
 const choose=async method=>{await page.locator('#comparison-method').selectOption(method);await page.waitForTimeout(120);await ready();};
 const finished=()=>page.waitForFunction(()=>!document.querySelector('#export-comparison')?.disabled,{},{timeout:180000});
 try{
  await page.goto(base);await ready();const baseline=await stable(),quasi=await results();
  check('default is still quasibinomial',await page.evaluate(()=>thermo.settings.p_method==='quasi_floor')&&quasi.every(r=>r.status==='available'));
  check('details and test selector start closed',await page.locator('#comparison-method').isHidden()&&await page.locator('#comparison-details').evaluate(e=>!e.open));
  check('all seven methods are available',await page.locator('#comparison-method option').count()===7);
  check('test explanations and technical assumptions start collapsed',await page.locator('#comparison-help').evaluate(e=>!e.open)&&await page.locator('#comparison-help-technical').evaluate(e=>!e.open));
  await page.locator('#comparison-details > summary').click();
  check('the method selector is immediately available at the top of Details',await page.locator('#comparison-method').isVisible()&&await page.evaluate(()=>document.querySelector('#comparison-method').getBoundingClientRect().top<document.querySelector('.quick-values').getBoundingClientRect().top));
  await page.locator('#comparison-help > summary').click();
  check('question guide covers all seven methods in five practical choices',await page.locator('.quick-test-guide tbody tr').count()===5&&await page.locator('.quick-test-guide').innerText().then(t=>['Welch','Quasibinomial','beta-binomial','Firth','Wilcoxon','rank permutation','Ordinary binomial'].every(name=>t.includes(name))));
  await page.locator('#comparison-help-technical > summary').click();
  check('reading explanations changes neither data nor probabilities',await stable()===baseline&&JSON.stringify((await results()).map(r=>r.p_value))===JSON.stringify(quasi.map(r=>r.p_value)));
  for(const [width,height]of [[320,568],[390,844],[1440,900]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(150);
   check(`${width}: the open test guide fits without horizontal scrolling`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#comparison-help').scrollWidth<=document.querySelector('#comparison-help').clientWidth));
   await page.locator('#comparison-help').screenshot({path:new URL(`artifacts/methods/${engine}-help-${width}.png`,import.meta.url).pathname});
  }
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{window.methodProgress=[];new MutationObserver(()=>{const t=document.querySelector('.comparison-progress')?.textContent;if(t&&window.methodProgress.at(-1)!==t)window.methodProgress.push(t);}).observe(document.querySelector('#quick-comparison'),{subtree:true,childList:true,characterData:true});});
  for(const method of ['firth','binomial','welch','wilcoxon','rank_permutation','beta_binomial']){
   await apply({p_resamples:999});await choose(method);await finished();const out=await results();
   check(`${method}: finishes with usable probabilities`,out.length===4&&out.every(r=>r.status==='available'&&Number.isFinite(r.p_value)));
   check(`${method}: plots and contributors are unchanged`,await stable()===baseline);
   check(`${method}: chosen method is named beside the quick result`,await page.locator('.quick-method-current').isVisible());
   check(`${method}: details show only applicable statistical columns`,await page.locator('.quick-values thead th').count()===(method==='beta_binomial'?4:3));
   check(`${method}: the selector stays available after updates`,await page.locator('#comparison-method').isVisible()&&await page.locator('#comparison-method').inputValue()===method);
   check(`${method}: explanation follows the selected test`,await page.locator('.help-active-method').textContent()===await page.locator('#comparison-method option:checked').textContent());
   check(`${method}: help and technical sections retain their open state`,await page.locator('#comparison-help').evaluate(e=>e.open)&&await page.locator('#comparison-help-technical').evaluate(e=>e.open));
   if(method==='beta_binomial'){
    check('bootstrap uses a worker and includes its reproducibility fields',out.every(r=>r.resamples===999&&Number.isInteger(r.seed)&&r.p_value===(r.tail_count+1)/1000));
    check('progress identifies the duration across the complete selection',await page.evaluate(()=>methodProgress.some(t=>t.includes('duration 2 of 4'))&&methodProgress.some(t=>t.includes('duration 4 of 4'))));
    check('simulation estimates have tappable MC labels',await page.locator('.comparison-mc').count()===4);
    await page.locator('.comparison-mc').first().click();
    check('MC explanation gives the actual exceedance count and resolution',await page.locator('.tip-card-body').innerText().then(t=>t.includes(`${out[0].tail_count} / 999`)&&t.includes('Resolution: 0.001')&&t.includes('(exceedances + 1)')));
    await page.locator('.tip-card-close').click();
    check('zero exceedances retain the calculated estimate and strict stars',out.some(r=>r.tail_count===0)&&out.filter(r=>r.tail_count===0).every(r=>r.p_value===.001&&r.symbol==='**')&&!(await page.locator('.comparison-p').allTextContents()).some(t=>t.includes('<')||t.includes('≤')));
    check('simulation options identify their attainable P-value resolution',await page.locator('#comparison-resamples option').allTextContents().then(t=>t[0].includes('min P 0.001')&&t[1].includes('min P 0.0005')&&t[2].includes('min P 0.0001')));
    await page.locator('#comparison-help > summary').click();
    await page.locator('#comparison-details').screenshot({path:new URL(`artifacts/methods/${engine}-mc-details.png`,import.meta.url).pathname});
    await page.locator('#comparison-help > summary').click();
    const first=out.map(r=>r.p_value);await choose('welch');await choose(method);await finished();check('returning to identical bootstrap inputs reuses identical results',JSON.stringify((await results()).map(r=>r.p_value))===JSON.stringify(first));
   }
  }
  for(const [width,height]of [[320,568],[390,844],[844,390],[1440,900]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(200);
   check(`${width}: optional controls fit the screen`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#comparison-advanced').scrollWidth<=document.querySelector('#comparison-advanced').clientWidth));
  }
  await page.setViewportSize({width:390,height:844});
  await apply({p_resamples:9999});await choose('firth');await page.waitForTimeout(300);
  check('switching away cancels simulation work without stale results',await page.locator('#comparison-method').inputValue()==='firth'&&(await results()).every(r=>r.method==='Firth logistic'&&r.status==='available'));
  const saved=await page.evaluate(async()=>{const S=await import('./js/settings.js');const doc=S.viewDocument({settings:thermo.settings,pairing:thermo.pairing,auc:thermo.auc,files:{},hashes:{},savedAt:'2026-12-11'});const restored=S.validateView(doc).settings;const old=structuredClone(doc);delete old.settings.p_method;delete old.settings.p_resamples;return{restored,legacy:S.validateView(old).settings};});
  check('saved views retain chosen method and simulation count',saved.restored.p_method==='firth'&&saved.restored.p_resamples===9999);
  check('older saved views retain the quasibinomial default',saved.legacy.p_method==='quasi_floor'&&saved.legacy.p_resamples===1999);
  const dl=page.waitForEvent('download');await page.locator('#export-comparison').click();const file=new URL(`artifacts/methods/${engine}-firth.csv`,import.meta.url).pathname;await(await dl).saveAs(file);const csv=readFileSync(file,'utf8');
  check('CSV identifies the actual test and contributing plates',csv.includes('method_key')&&csv.includes('firth')&&csv.includes('reference_observation_ids')&&!csv.split('\n')[0].includes('"job"'));
  await page.locator('#quick-comparison').scrollIntoViewIfNeeded();await page.screenshot({path:new URL(`artifacts/methods/${engine}-phone.png`,import.meta.url).pathname});
  await choose('quasi_floor');check('returning to default restores its exact original probabilities',JSON.stringify((await results()).map(r=>r.p_value))===JSON.stringify(quasi.map(r=>r.p_value)));
  const latest=process.env.THERMO_TEST_CSV||fileURLToPath(new URL('../../data/Lithgow_SKKU_ldh.csv',import.meta.url));await page.locator('#file-SKKU').setInputFiles(latest);await page.waitForFunction(()=>thermo.files.SKKU?.name==='Lithgow_SKKU_ldh.csv'&&thermo.view?.ok);
  await apply({sources:['SKKU'],genotype:['sma-6(wk7)','sma-6(wk7); rbm-17(ok2027)'],strain:[],culture:['20°C'],bacteria:['OP50-1'],config:['standard'],sync:['standard'],dates:['1900-01-01','2100-01-01'],hours:[2,3.5],group:'genotype',facet:'none'});
  const latestBaseline=await stable();
  for(const method of ['quasi_floor','firth','binomial','welch','wilcoxon']){
   await choose(method);const out=await results(),r25=out.find(r=>r.hours===2.5);
   check(`${method}: both sets of missed-time-point plates are retained`,r25.status==='available'&&r25.reference_plates===54&&r25.comparison_plates===21);
   check(`${method}: latest-data plot and contributors are unchanged`,await stable()===latestBaseline);
  }
  check('no uncaught browser errors',errors.length===0);r.result='PASS';
 }catch(e){r.result='FAIL';r.error=e.stack;console.error(engine,e);await page.screenshot({path:new URL(`artifacts/methods/${engine}-failure.png`,import.meta.url).pathname,fullPage:true}).catch(()=>{});}finally{await browser.close();}
}
writeFileSync(new URL('artifacts/methods-browser.json',import.meta.url),JSON.stringify({base,reports},null,2));for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks)`);if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
