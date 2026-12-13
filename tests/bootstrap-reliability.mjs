import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const moduleURL=process.argv[2]?pathToFileURL(process.argv[2]):new URL('../dist/js/resampling-tests.js',import.meta.url);
const {runAdvancedTest}=await import(moduleURL),cases=JSON.parse(readFileSync(new URL('fixtures/bootstrap-reliability-cases.json',import.meta.url))),rows=[];
for(const [i,c]of cases.entries()){
 const start=performance.now(),r=runAdvancedTest(c.payload),seconds=(performance.now()-start)/1000;
 rows.push({case_id:c.case_id,plates:[c.a.length,c.b.length],seconds,status:r.status,reason:r.reason,p_value:r.p_value,seed:c.payload.seed,resamples:r.resamples,completed:r.resamples_completed,fit_retries:r.fit_retries||0,bootstrap_fit_retries:r.bootstrap_fit_retries||0,bootstrap_failures:r.bootstrap_failures||0});
 console.log(`${i+1}/${cases.length} ${c.case_id}: ${r.status} (${seconds.toFixed(2)} s)`);
 writeFileSync(process.argv[3]||new URL('artifacts/bootstrap-reliability.json',import.meta.url),JSON.stringify({comparisons:rows.length,numerical_failures:rows.filter(r=>r.status!=='available').length,total_seconds:rows.reduce((s,r)=>s+r.seconds,0),rows},null,2));
}
