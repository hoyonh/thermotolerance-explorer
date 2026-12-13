import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
const base = process.env.THERMO_TEST_URL || 'http://127.0.0.1:8874/', reports = [];
mkdirSync(new URL('artifacts/significance/', import.meta.url), {recursive:true});
for (const [engine, type, options] of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]) {
  const browser = await type.launch(options), page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true});
  const report = {engine,checks:[]}, errors=[]; reports.push(report); page.on('pageerror',e=>errors.push(e.message));
  const check = (name,ok) => {assert.ok(ok,name);report.checks.push(name);};
  const apply = async patch => {await page.evaluate(p=>{Object.assign(thermo.settings,p);thermo.syncAll();thermo.update();},patch);await page.waitForTimeout(150);};
  const data = () => page.evaluate(()=>JSON.stringify({summary:thermo.view.summary,ids:thermo.view.data.map(r=>r.observation_id)}));
  const labelsMatch = () => page.evaluate(async()=>{
    const {quickComparisons,comparisonSymbol}=await import('./js/quick-comparison.js'),{pagePanels}=await import('./js/pipeline.js');
    const shown=new Set(pagePanels(thermo.view.panels,thermo.settings.panel_page));
    const expected=quickComparisons(thermo.view).filter(r=>shown.has(r.panel)&&r.status==='available');
    const labels=[...document.querySelectorAll('#curve_container .significance-label')];
    return labels.length===expected.length&&labels.every(label=>{
      const r=expected.find(r=>r.panel===label.dataset.panel&&r.hours===+label.dataset.hour);
      return r&&+label.dataset.p===r.p_value&&label.querySelector('text').textContent===comparisonSymbol(r);
    });
  });
  const geometry = () => page.locator('#curve_container svg').evaluate(svg=>{
    const bounds=svg.getBoundingClientRect(),labels=[...svg.querySelectorAll('.significance-label text')].map(e=>e.getBoundingClientRect());
    const fits=[...svg.querySelectorAll('text')].every(e=>{const b=e.getBoundingClientRect();return b.left>=bounds.left-1&&b.right<=bounds.right+1&&b.top>=bounds.top-1&&b.bottom<=bounds.bottom+1;});
    const clear=labels.every(a=>!labels.some(b=>a!==b&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top));
    return fits&&clear;
  });
  const artifact = name => new URL(`artifacts/significance/${engine}-${name}`,import.meta.url).pathname;
  try {
    await page.goto(base);await page.waitForFunction(()=>thermo?.view?.ok&&thermo.glossary?.configs?.length&&document.querySelector('#show-significance'));
    const original=await data();
    check('annotations start off',!(await page.locator('#show-significance').isChecked())&&await page.locator('.significance-label').count()===0);
    check('default figure retains its dimensions',await page.locator('#curve_container svg').evaluate(e=>e.getAttribute('width')==='336'&&e.getAttribute('height')==='381'));
    await page.locator('#show-significance').check();await page.waitForFunction(()=>document.querySelectorAll('.significance-label').length===4);
    check('labels use the exact same results as the tiles',await labelsMatch());
    check('toggle leaves every observation and summary unchanged',await data()===original);
    check('method is visible when annotations are enabled',await page.locator('.quick-method-current').innerText().then(t=>t.includes('Quasibinomial')));
    for(const [width,height] of [[320,568],[390,844],[844,390],[844,300],[1440,900]]) {
      await page.setViewportSize({width,height});await page.waitForTimeout(300);
      check(`${width}x${height}: annotations and axes fit without overlap`,await geometry());
      check(`${width}x${height}: labels retain the tested hours and results`,await labelsMatch());
      check(`${width}x${height}: page fits screen`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.locator('#curve_container').evaluate(e=>e.scrollIntoView({block:'start'}));
      await page.screenshot({path:artifact(`${width}-${height}.png`)});
    }
    await apply({p_method:'firth'});check('switching method refreshes annotations',await labelsMatch()&&await page.locator('.significance-label title').first().textContent().then(t=>t.includes('Firth')));
    const download=page.waitForEvent('download');await page.locator('#plot-svg').click();await(await download).saveAs(artifact('figure.svg'));
    const svg=readFileSync(artifact('figure.svg'),'utf8');
    check('SVG export includes displayed labels and selected method caption',(svg.match(/class="significance-label"/g)||[]).length===4&&svg.includes('Significance: Firth logistic')&&svg.includes('NS P ≥ 0.05'));
    const pngDownload=page.waitForEvent('download');await page.locator('#plot-png').click();await(await pngDownload).saveAs(artifact('figure.png'));
    const png=readFileSync(artifact('figure.png'));
    check('PNG export renders the annotated figure and caption',png.subarray(1,4).toString()==='PNG'&&png.readUInt32BE(16)===1980&&png.readUInt32BE(20)>900);
    const restored=await page.evaluate(async()=>{
      const S=await import('./js/settings.js'),doc=S.viewDocument({settings:thermo.settings,files:{},hashes:{}}),on=S.validateView(doc).settings.show_significance;
      delete doc.settings.show_significance;
      return {on,oldView:S.validateView(doc).settings.show_significance,reset:S.resetSettings(thermo.settings,{sources:[],defaults:{},dateRange:thermo.settings.dates,hourRange:thermo.settings.hours}).show_significance};
    });
    check('saved views preserve the choice; older views default to off',restored.on===true&&restored.oldView===false&&restored.reset===true);
    await apply({p_method:'rank_permutation',p_resamples:999});
    await page.waitForFunction(()=>document.querySelectorAll('.significance-label').length===4,{},{timeout:30000});
    check('background calculation updates plot annotations',await labelsMatch());
    await apply({p_method:'quasi_floor',sources:['SKKU','JHU'],bacteria:['OP50-1','OP50']});
    check('a panel missing a group has no significance labels',await labelsMatch()&&await page.locator('.significance-label').count()===4);
    await apply({sources:['SKKU'],bacteria:['OP50-1'],genotype:['wild type','sma-9(wk55)','daf-1(m40)']});
    check('three groups clear the labels and hide the toggle',await page.locator('.significance-label').count()===0&&await page.locator('#show-significance').count()===0);
    await apply({genotype:['wild type','sma-9(wk55)']});check('returning to two groups restores the display choice',await labelsMatch()&&await page.locator('#show-significance').isChecked());
    await apply({config:[],sync:[]});check('untested mixed conditions have no labels',await page.locator('.significance-label').count()===0);
    await apply({config:['standard'],sync:['standard'],facet:'date'});check('faceted annotations use only displayed panels',await labelsMatch());
    await apply({panel_page:2});check('panel page changes clear annotations from the previous page',await labelsMatch());
    await apply({facet:'none',panel_page:1});
    // Exercise 100% survival, very wide error bars, NS and adjacent durations.
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);
    await page.evaluate(async()=>{
      const {curvePlot}=await import('./js/plots.js'),v=thermo.view,panel=v.panels[0],hours=[2,2.01,2.02,3.5],summary=hours.flatMap(hours=>v.order.map(curve=>({panel,curve,hours,mean:100,se:30,ci95:99,sd:40})));
      const rows=summary.map((r,i)=>({...r,observation_id:`fixture${i}`,survival_pct:100}));
      const comparisons=hours.map((hours,i)=>({panel,hours,status:'available',symbol:i===1?'NS':'***',p_value:i===1?.7:.0001,method:'Geometry fixture'}));
      document.querySelector('#curve_container').innerHTML=curvePlot({rows,summary,panels:[panel],order:v.order,mode:'points',uncertainty:'ci95',width:336,comparisons}).svg;
    });
    check('close durations and 100% survival remain readable',await geometry());
    check('annotations sit above points and error bars',await page.locator('#curve_container svg').evaluate(svg=>{
      const bottom=Math.max(...[...svg.querySelectorAll('.significance-label text')].map(e=>e.getBoundingClientRect().bottom));
      return [...svg.querySelectorAll('.mark')].every(e=>e.getBoundingClientRect().top>bottom);
    }));
    await page.locator('#curve_container').screenshot({path:artifact('adjacent-durations.png')});await apply({show_significance:false});
    check('turning annotations off clears them completely',await page.locator('.significance-label').count()===0&&!(await page.locator('#show-significance').isChecked()));
    check('no uncaught page errors',errors.length===0);report.result='PASS';
  }catch(e){report.result='FAIL';report.error=e.stack;console.error(engine,e);await page.screenshot({path:artifact('failure.png')}).catch(()=>{});}finally{await browser.close();}
}
writeFileSync(new URL('artifacts/significance-browser.json',import.meta.url),JSON.stringify({base,reports},null,2));
for(const r of reports)console.log(`${r.engine}: ${r.result} (${r.checks.length} checks)`);
if(reports.some(r=>r.result!=='PASS'))process.exitCode=1;
