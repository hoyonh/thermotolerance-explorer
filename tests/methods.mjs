import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import vm from 'node:vm';
import {comparisonTest} from '../dist/js/comparison-methods.js';
import {quickComparisons} from '../dist/js/quick-comparison.js';
import {defaultSettings} from '../dist/js/settings.js';
import {curveSummary} from '../dist/js/pipeline.js';
import {evidenceSymbol} from '../dist/js/quasibinomial.js';
import {betaBinomialComparison,rankPermutationTest,randomStream,simulateBetaBinomial,runAdvancedTest,resamplingWorkerSource} from '../dist/js/resampling-tests.js';
const cases=JSON.parse(readFileSync(new URL('fixtures/quasi-cases.json',import.meta.url))),ref=JSON.parse(readFileSync(new URL('fixtures/method-reference.json',import.meta.url))),by=new Map(cases.map(c=>[c.case_id,c]));
let checks=0;const check=(name,ok)=>{assert.ok(ok,name);checks++;},report={methods:{}};
for(const method of ['firth','binomial','welch','wilcoxon']){
 let matched=0,unavailable=0,maxError=0;
 for(const e of ref.results){const c=by.get(e.case_id),r=comparisonTest(c.a,c.b,method),expected=e[method];
  if(r.status!=='available'){check(`${method} ${c.case_id}: unavailable is mathematically explained`,!!r.reason&&(!!expected.error||expected.p===null||c.a.length<2||c.b.length<2));unavailable++;continue;}
  check(`${method} ${c.case_id}: R returned a finite probability`,Number.isFinite(expected.p));
  const err=Math.abs(r.p_value-expected.p);maxError=Math.max(maxError,err);
  check(`${method} ${c.case_id}: probability matches R`,err<1e-6);
  check(`${method} ${c.case_id}: stars match R`,r.symbol===evidenceSymbol(expected.p));matched++;
 }
 report.methods[method]={matched,unavailable,max_absolute_p_error:maxError};
}
const resamplingRef=JSON.parse(readFileSync(new URL('fixtures/resampling-reference.json',import.meta.url)));let beta=0,rank=0;
for(const e of resamplingRef){const c=by.get(e.case_id),counts=x=>x.map(r=>({y:r.alive,n:r.alive+r.dead})),r=betaBinomialComparison(counts(c.a),counts(c.b));
 check(`${c.case_id}: beta-binomial fit converges`,r.converged);
 check(`${c.case_id}: beta-binomial LR matches independent R optimizer`,Math.abs(r.statistic-e.statistic)<1e-5);
 check(`${c.case_id}: beta dispersion matches R`,Math.abs(r.fullFit.rho-e.rho)<1e-4);
 check(`${c.case_id}: fitted probabilities match R`,r.fullFit.probabilities.every((p,i)=>Math.abs(p-e.probabilities[i])<1e-4));beta++;
 if(e.rank_permutation_p!==null&&c.a.length>=2&&c.b.length>=2){const r=rankPermutationTest(c.a.map(x=>100*x.alive/(x.alive+x.dead)),c.b.map(x=>100*x.alive/(x.alive+x.dead)));check(`${c.case_id}: tied-rank permutation matches R enumeration`,Math.abs(r.p_value-e.rank_permutation_p)<1e-12);rank++;}
}
const c=cases.find(c=>c.dataset==='overdispersion'),pending=comparisonTest(c.a,c.b,'rank_permutation',999),input=JSON.stringify(pending.job.payload);
check('resampling inputs include all plates',pending.job.payload.a.length===c.a.length&&pending.job.payload.b.length===c.b.length);
check('resampling seeds are reproducible',input===JSON.stringify(comparisonTest(c.a,c.b,'rank_permutation',999).job.payload));
check('changing simulation count changes the cache key',pending.job.key!==comparisonTest(c.a,c.b,'rank_permutation',1999).job.key);
check('changing observations changes the cache key',pending.job.key!==comparisonTest([...c.a,{alive:2,dead:18}],c.b,'rank_permutation',999).job.key);
const snapshot=JSON.stringify(c);comparisonTest(c.a,c.b,'firth');comparisonTest(c.a,c.b,'welch');check('alternatives leave source data untouched',snapshot===JSON.stringify(c));
const rows=[[0,20,'A','run1'],[0,20,'A','run1'],[0,20,'A','run1'],[20,0,'A','run2'],[8,12,'B','run3'],[8,12,'B','run4']].map(([alive,dead,curve,run_id],i)=>({alive,dead,curve,run_id,survival_pct:100*alive/(alive+dead),panel:'All',hours:3,source:'SKKU',culture:'20°C',bacteria:'OP50-1',config:'standard',sync:'standard',observation_id:'p'+i}));
const settings={...defaultSettings(),unit:'run',p_method:'welch'},dec={rows,levels:['A','B']};
const weighted=quickComparisons({ok:true,settings,dec,summary:curveSummary(dec,settings),order:['A','B'],panels:['All']})[0];
check('Welch retains plate weighting when the plot uses run means',weighted.test_difference_pp===15&&weighted.difference_pp===-10);
check('existing direction flag also covers Welch with run-weighted plots',weighted.direction_disagrees);
// Reproduce the bootstrap's entire sample stream for independent R refitting.
const count=x=>x.map(r=>({y:r.alive,n:r.alive+r.dead})),a=count(c.a),b=count(c.b),fit=betaBinomialComparison(a,b),seed=20261211,rng=randomStream(seed),samples=[];
const beforeRetry=JSON.stringify([a,b]),recovered=betaBinomialComparison(a,b,{maxIterations:1,starts:[.1]});
check('an interrupted fit retries both models successfully',recovered.converged&&recovered.fit_retries===2);
check('retry recovers the independently validated likelihood ratio',Math.abs(recovered.statistic-fit.statistic)<1e-6);
check('retry keeps exactly the same observations',JSON.stringify([a,b])===beforeRetry);
for(let i=0;i<999;i++){const z=simulateBetaBinomial([...a,...b].map(r=>r.n),fit.nullFit.probabilities[0],fit.nullFit.rho,rng);samples.push({a:z.slice(0,a.length),b:z.slice(a.length)});}
const boot=runAdvancedTest({method:'beta_binomial',a,b,resamples:999,seed});check('bootstrap completes all requested simulations',boot.status==='available'&&boot.resamples===999);
check('Monte Carlo estimate uses the full tail count',boot.p_value===(boot.tail_count+1)/1000);
check('bootstrap records completion and retries without dropping draws',boot.resamples_completed===999&&Number.isInteger(boot.bootstrap_fit_retries)&&boot.bootstrap_failures===0);
// The import-free worker must use exactly the same validated mathematics.
const messages=[],self={postMessage:m=>messages.push(m)};vm.runInNewContext(resamplingWorkerSource(),{self});
for(const payload of [{method:'beta_binomial',a,b,resamples:999,seed},pending.job.payload,{method:'rank_permutation',a:Array.from({length:150},(_,i)=>i),b:Array.from({length:150},(_,i)=>i+50),resamples:999,seed}]){
 messages.length=0;self.onmessage({data:{key:'worker-parity',payload}});
 check(`${payload.method}: self-contained worker matches the validated calculation`,JSON.stringify(messages.at(-1).result)===JSON.stringify(runAdvancedTest(payload)));
}
mkdirSync(new URL('artifacts',import.meta.url),{recursive:true});writeFileSync(new URL('fixtures/bootstrap-input.json',import.meta.url),JSON.stringify({a,b,samples,statistic:fit.statistic,expected_p:boot.p_value}));
report.result='PASS';report.checks=checks;report.beta_reference_cases=beta;report.exact_rank_reference_cases=rank;report.bootstrap=boot;report.R_version=ref.R_version;report.logistf_version=ref.logistf_version;
writeFileSync(new URL('artifacts/methods.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
