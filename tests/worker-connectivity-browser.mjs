import assert from 'node:assert/strict';import {chromium,webkit} from 'playwright';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import {fileURLToPath} from 'node:url';
const baseline=process.argv.includes('--baseline'),base=process.env.THERMO_TEST_URL||'http://127.0.0.1:8874/',reports=[];mkdirSync(new URL('artifacts/worker/',import.meta.url),{recursive:true});
for(const [engine,type,opts]of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
 const browser=await type.launch(opts),r={engine,checks:[],runs:[]};reports.push(r);const check=(name,ok)=>{assert.ok(ok,name);r.checks.push(name);};
 try{
  for(const [name,offline,latest]of baseline?[['online',false,false],['server-unreachable',true,false]]:[['online',false,false],['server-unreachable',true,false],['latest-server-unreachable',true,true]]){
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),page=await context.newPage();await page.bringToFront();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.waitForFunction(()=>thermo?.view?.ok&&thermo.glossary?.configs?.length&&thermo.files.SKKU&&thermo.view.order.length===2&&document.querySelector('#curve_container svg'));
   await page.evaluate(async()=>{window.__workerComparisons=(await import('./js/quick-comparison.js')).quickComparisons;});
   if(latest){await page.locator('#file-SKKU').setInputFiles(process.env.THERMO_TEST_CSV||fileURLToPath(new URL('../../data/Lithgow_SKKU_ldh.csv',import.meta.url)));await page.waitForFunction(()=>thermo.files.SKKU?.name==='Lithgow_SKKU_ldh.csv'&&thermo.view?.ok);}
   await page.evaluate(()=>{thermo.settings.p_resamples=999;thermo.update();});await page.waitForFunction(()=>thermo.view.settings.p_resamples===999);
   const before=await page.evaluate(()=>JSON.stringify({summary:thermo.view.summary,ids:thermo.view.data.map(r=>r.observation_id)}));
   if(offline)await context.route('**/*',route=>/^https?:/.test(route.request().url())?route.abort('connectionrefused'):route.continue());
   for(const method of ['rank_permutation','beta_binomial']){
    await page.evaluate(method=>{thermo.settings.p_method=method;thermo.update();},method);await page.waitForTimeout(100);
    await page.waitForFunction(method=>{if(thermo.view.settings.p_method!==method)return false;const r=__workerComparisons(thermo.view);return r.length===4&&r.every(r=>r.status!=='pending');},method,{polling:100,timeout:baseline&&offline?5000:90000}).catch(e=>{if(!(baseline&&offline))throw e;});
    const results=await page.evaluate(async()=>{const {quickComparisons}=await import('./js/quick-comparison.js');return quickComparisons(thermo.view).map(r=>({hours:r.hours,status:r.status,p:r.p_value,reason:r.reason,plates:[r.reference_plates,r.comparison_plates]}));});
    r.runs.push({name,method,results});console.log(`${engine} ${name} ${method}: ${results.map(r=>r.status).join(', ')}`);
    check(`${name} ${method}: expected completion`,baseline&&offline?results.every(r=>(r.status==='unavailable'||r.status==='pending')&&r.p===null):results.length===4&&results.every(r=>r.status==='available'&&Number.isFinite(r.p)));
    check(`${name} ${method}: plot data unchanged`,await page.evaluate(()=>JSON.stringify({summary:thermo.view.summary,ids:thermo.view.data.map(r=>r.observation_id)}))===before);
    if(!baseline&&name==='server-unreachable'){const online=r.runs.find(z=>z.name==='online'&&z.method===method);check(`${method}: identical results with and without the server`,JSON.stringify(results.map(r=>r.p))===JSON.stringify(online.results.map(r=>r.p)));}
   }
   check(`${name}: no uncaught page errors`,errors.length===0);await context.close();
  }
  r.result='PASS';
 }catch(e){r.result='FAIL';r.error=e.stack;console.error(engine,e);}finally{await browser.close();}
}
writeFileSync(new URL(`artifacts/worker-connectivity${baseline?'-before':''}.json`,import.meta.url),JSON.stringify({base,baseline,reports},null,2));for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks)`);if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
