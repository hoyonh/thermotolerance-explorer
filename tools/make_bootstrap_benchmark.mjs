import {readFileSync,writeFileSync} from 'node:fs';
import {quasibinomialTwoGroups} from '../dist/js/quasibinomial.js';
import {seedFor} from '../dist/js/resampling-tests.js';
import {readCsv} from '../dist/js/csv.js';import {normaliseData} from '../dist/js/data.js';import {defaultSettings} from '../dist/js/settings.js';import {filtered} from '../dist/js/pipeline.js';
const all=JSON.parse(readFileSync(new URL('../tests/fixtures/quasi-cases.json',import.meta.url))).filter(c=>c.dataset.endsWith('.csv')&&c.a.length>=2&&c.b.length>=2);
const eligible=all.filter(c=>{const z=[...c.a,...c.b];return z.some(r=>r.alive>0)&&z.some(r=>r.dead>0);});
const chosen=new Map();
for(const score of [c=>c.a.length+c.b.length,c=>quasibinomialTwoGroups(c.a,c.b).dispersion_used||1,c=>[...c.a,...c.b].reduce((s,r)=>s+r.alive,0)/[...c.a,...c.b].reduce((s,r)=>s+r.alive+r.dead,0)]){
 const sorted=[...eligible].sort((a,b)=>score(a)-score(b));
 for(let i=0;i<8;i++){const c=sorted[Math.round(i*(sorted.length-1)/7)];chosen.set(c.case_id,c);}
}
const addPairs=(file,pairs,prefix)=>{
 const rows=normaliseData(readCsv(readFileSync(file,'utf8')),'SKKU').rows;
 for(const [index,genotype]of pairs.entries()){
  const settings={...defaultSettings(),sources:['SKKU'],genotype,culture:['20°C'],bacteria:['OP50-1'],config:['standard'],sync:['standard'],dates:['1900-01-01','2100-01-01'],hours:[2,3.5]};const z=filtered(rows,settings).data;
  for(const h of [2,2.5,3,3.5])chosen.set(`${prefix}-${index}-${h}`,{case_id:`${prefix}-${index}-${h}`,a:z.filter(r=>r.genotype===genotype[0]&&r.hours===h).map(({alive,dead})=>({alive,dead})),b:z.filter(r=>r.genotype===genotype[1]&&r.hours===h).map(({alive,dead})=>({alive,dead}))});
 }
};
addPairs(new URL('../dist/data/skku_manuscript.csv',import.meta.url),[['wild type','sma-9(wk55)']],'opening');
addPairs(process.env.THERMO_TEST_CSV||new URL('../../data/Lithgow_SKKU_ldh.csv',import.meta.url),[['wild type','sma-9(wk55)'],['sma-6(wk7)','sma-6(wk7); rbm-17(ldh101)'],['sma-6(wk7)','sma-6(wk7); rbm-17(ok2027)']],'latest');
const cases=[...chosen.values()].map(c=>{const payload={method:'beta_binomial',a:c.a.map(r=>({y:r.alive,n:r.alive+r.dead})),b:c.b.map(r=>({y:r.alive,n:r.alive+r.dead})),resamples:999};return{...c,payload:{...payload,seed:seedFor(JSON.stringify(payload))}};});
writeFileSync(new URL('../tests/fixtures/bootstrap-reliability-cases.json',import.meta.url),JSON.stringify(cases));console.log(`${cases.length} fixed comparisons spanning plate numbers, dispersion, survival and current uploaded data`);
