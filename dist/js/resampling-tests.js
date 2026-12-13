// MAD viewer's rank permutation and beta-binomial procedures, reused for survival counts.
import {mean,logGamma,significance} from './plate-tests.js';
const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const testLabels={rank_permutation:'Rank permutation (including ties)',beta_binomial:'Beta-binomial (bootstrap P)'};
export function unavailableTest(reason,method,nA,nB=0){return {status:'unavailable',reason,method,n_a:nA,n_b:nB,p_value:null,symbol:'—',statistic:null,df:null,ci_low:null,ci_high:null};}
const result=(method,n,m,p,extra={})=>({status:'available',reason:'',method,n_a:n,n_b:m,p_value:p,symbol:significance(p),ci_low:null,ci_high:null,df:null,...extra});
export function validCounts(a){return a.every(r=>Number.isSafeInteger(r.y)&&Number.isSafeInteger(r.n)&&r.n>0&&r.y>=0&&r.y<=r.n);}
const binLog=(y,n,p)=>p<=0?y===0?0:-Infinity:p>=1?y===n?0:-Infinity:y*Math.log(p)+(n-y)*Math.log1p(-p);
export function randomStream(seed){let state=seed>>>0;return ()=>((state=Math.imul(state,1664525)+1013904223>>>0)+.5)/4294967296;}
export function seedFor(value){let h=2166136261;for(const c of value){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
export function simulationCount(value){return [999,1999,9999].includes(Number(value))?Number(value):1999;}
function mcSummary(exceed,B){const p=(exceed+1)/(B+1);return {p,monte_carlo_se:Math.sqrt(p*(1-p)/(B+1)),resamples:B,tail_count:exceed,p_value_resolution:1/(B+1)};}
export function rankPermutationTest(a,b,{resamples=1999,seed=20261211,onProgress=()=>{},exactBudget=30000000}={}){
 a=a.filter(finite);b=b.filter(finite);const n=a.length,m=b.length,method=testLabels.rank_permutation;
 if(n<2||m<2)return unavailableTest('At least two usable observations per group are required.',method,n,m);
 const N=n+m,small=n<=m?a:b,large=n<=m?b:a,k=small.length;
 const sorted=[...small.map(v=>({v,a:true})),...large.map(v=>({v,a:false}))].sort((x,y)=>x.v-y.v),ranks=[];let observedSum=0;
 for(let i=0;i<N;){let j=i+1;while(j<N&&sorted[j].v===sorted[i].v)j++;const rank=i+j+1;for(let t=i;t<j;t++){ranks.push(rank);if(sorted[t].a)observedSum+=rank;}i=j;}
 const center=k*(N+1),observed=Math.abs(observedSum-center),maxSum=ranks.slice(-k).reduce((s,r)=>s+r,0),base={statistic:observed/2,inference:'Two-sided absolute deviation of the mid-rank sum; labels exchangeable under the null',mean_difference:mean(b)-mean(a)};
 if(observed===0)return result(method+' (exact)',n,m,1,{...base,permutation_exact:true});
 if(N*k*(maxSum+1)<exactBudget){
  const dp=Array.from({length:k+1},()=>new Float64Array(maxSum+1));dp[0][0]=1;
  for(let i=0;i<N;i++){const rank=ranks[i];for(let c=Math.min(k,i+1);c>=1;c--)for(let s=maxSum;s>=rank;s--)dp[c][s]+=dp[c-1][s-rank];}
  let total=0,tail=0;for(let s=0;s<=maxSum;s++){total+=dp[k][s];if(Math.abs(s-center)>=observed)tail+=dp[k][s];}
  return result(method+' (exact)',n,m,clamp(tail/total,0,1),{...base,permutation_exact:true});
 }
 const B=simulationCount(resamples),rng=randomStream(seed),indices=new Int32Array(N);let exceed=0;
 for(let r=0;r<B;r++){
  for(let i=0;i<N;i++)indices[i]=i;let sum=0;
  for(let i=0;i<k;i++){const j=i+Math.floor(rng()*(N-i)),v=indices[j];indices[j]=indices[i];indices[i]=v;sum+=ranks[v];}
  if(Math.abs(sum-center)>=observed)exceed++;
  if((r+1)%100===0)onProgress(r+1,B);
 }
 const mc=mcSummary(exceed,B);return result(method+' (Monte Carlo)',n,m,mc.p,{...base,...mc,seed,permutation_exact:false});
}
const logit=p=>Math.log(p/(1-p)),logistic=x=>x>=0?1/(1+Math.exp(-x)):Math.exp(x)/(1+Math.exp(x));
// Bounded Nelder-Mead; binomial and all-zero/all-one solutions are considered
// explicitly, rather than relying on an optimizer to approximate their boundary.
function minimize(fn,start,lower,upper,{maxIterations=550}={}){
 const d=start.length,project=x=>x.map((v,j)=>clamp(v,lower[j],upper[j])),point=x=>{x=project(x);return {x,f:fn(x)};};
 let simplex=[point(start),...start.map((_,j)=>point(start.map((v,i)=>v+(i===j?(i===d-1?.8:.35):0))))],converged=false;
 for(let it=0;it<maxIterations;it++){
  simplex.sort((a,b)=>a.f-b.f);const best=simplex[0],worst=simplex[d];
  if(worst.f-best.f<1e-8&&Math.max(...simplex.flatMap(p=>p.x.map((v,j)=>Math.abs(v-best.x[j]))))<2e-4){converged=true;break;}
  const center=Array.from({length:d},(_,j)=>simplex.slice(0,d).reduce((s,p)=>s+p.x[j],0)/d),towards=factor=>point(center.map((v,j)=>v+factor*(v-worst.x[j]))),reflected=towards(1);
  if(reflected.f<best.f){const expanded=towards(2);simplex[d]=expanded.f<reflected.f?expanded:reflected;}
  else if(reflected.f<simplex[d-1].f)simplex[d]=reflected;
  else{
   const outside=reflected.f<worst.f,contracted=towards(outside?.5:-.5);
   if(contracted.f<(outside?reflected.f:worst.f))simplex[d]=contracted;
   else simplex=simplex.map((p,i)=>i?point(p.x.map((v,j)=>(v+best.x[j])/2)):p);
  }
 }
 simplex.sort((a,b)=>a.f-b.f);return {...simplex[0],converged};
}
export function betaBinomialFit(y,n,g,{starts=[.01,.1,.35],maxIterations=550}={}){
 const k=Math.max(...g)+1,totals=Array(k).fill(0),sums=Array(k).fill(0);for(let i=0;i<y.length;i++){totals[g[i]]+=n[i];sums[g[i]]+=y[i];}
 const p0=sums.map((v,i)=>v/totals[i]),active=p0.map((p,i)=>p>0&&p<1?i:-1).filter(i=>i>=0),llBin=y.reduce((s,v,i)=>s+binLog(v,n[i],p0[g[i]]),0);
 if(!active.length)return {probabilities:p0,rho:0,ll:llBin,converged:true,boundary:'binomial'};
 // Many plates have the same counts. Evaluate identical likelihood terms once
 // per optimizer step, then sum them in the ORIGINAL plate order. This retains
 // every plate and the exact floating-point calculation while reducing work.
 const cells=[],cellMap=new Map(),denominators=[],denominatorMap=new Map(),plateCells=[];
 for(let i=0;i<y.length;i++){
  const denominatorKey=`${g[i]}|${n[i]}`;
  if(!denominatorMap.has(denominatorKey)){denominatorMap.set(denominatorKey,denominators.length);denominators.push({g:g[i],n:n[i]});}
  const cellKey=`${g[i]}|${n[i]}|${y[i]}`;
  if(!cellMap.has(cellKey)){cellMap.set(cellKey,cells.length);cells.push({g:g[i],n:n[i],y:y[i],denominator:denominatorMap.get(denominatorKey)});}
  plateCells.push(cellMap.get(cellKey));
 }
 const decode=par=>{const p=[...p0];active.forEach((j,i)=>p[j]=logistic(par[i]));return {p,rho:logistic(par.at(-1))};};
 const fn=par=>{
  const {p,rho}=decode(par),precision=(1-rho)/rho,ab=p.map(mu=>{const a=mu*precision,b=(1-mu)*precision;return [a,b,-logGamma(a)-logGamma(b)+logGamma(a+b)];});let ll=0;
  const denominatorTerms=denominators.map(d=>logGamma(d.n+ab[d.g][0]+ab[d.g][1]));
  const terms=cells.map(c=>{
   if(p[c.g]===0||p[c.g]===1)return binLog(c.y,c.n,p[c.g]);
   const [a,b,constant]=ab[c.g];
   return logGamma(c.y+a)+logGamma(c.n-c.y+b)-denominatorTerms[c.denominator]+constant;
  });
  for(const cell of plateCells)ll+=terms[cell];
  return finite(ll)?-ll:1e300;
 };
 let best=null;for(const rho of starts){const fit=minimize(fn,[...active.map(i=>logit(p0[i])),logit(clamp(rho,.00001,.95))],[...active.map(()=>-20),-13.8],[...active.map(()=>20),8],{maxIterations});if(!best||fit.f<best.f)best=fit;}
 if(!best||-best.f<=llBin+1e-6)return {probabilities:p0,rho:0,ll:llBin,converged:true,boundary:'binomial'};
 const a=decode(best.x);return {probabilities:a.p,rho:a.rho,ll:-best.f,converged:best.converged,boundary:a.rho>.999?'upper dispersion limit':a.p.some(p=>p<1e-8||p>1-1e-8)?'probability limit':''};
}
export function betaBinomialComparison(a,b,options={}){
 const z=[...a,...b],y=z.map(r=>r.y),n=z.map(r=>r.n),g=z.map((_,i)=>i<a.length?0:1);
 let nullFit=betaBinomialFit(y,n,g.map(()=>0),options),fitRetries=0;
 let fullFit=betaBinomialFit(y,n,g,options);
 // Retry the same observations with more starts and iterations. Never replace
 // a difficult simulated dataset with a new draw or drop it from the tail count.
 if(!nullFit.converged||!finite(nullFit.ll)){
  fitRetries++;
  nullFit=betaBinomialFit(y,n,g.map(()=>0),{starts:[nullFit.rho||.001,.001,.03,.15,.5,.9],maxIterations:2000});
 }
 if(fullFit.ll<nullFit.ll-1e-5||!fullFit.converged||!finite(fullFit.ll)){
  fitRetries++;
  fullFit=betaBinomialFit(y,n,g,{starts:[nullFit.rho||.001,fullFit.rho||.01,.001,.03,.15,.5,.9],maxIterations:2000});
 }
 return {statistic:Math.max(0,2*(fullFit.ll-nullFit.ll)),nullFit,fullFit,fit_retries:fitRetries,converged:nullFit.converged&&fullFit.converged&&finite(nullFit.ll)&&finite(fullFit.ll)&&fullFit.ll>=nullFit.ll-1e-5};
}
function normal(rng){return Math.sqrt(-2*Math.log(rng()))*Math.cos(2*Math.PI*rng());}
function gamma(shape,rng){
 if(shape<1)return gamma(shape+1,rng)*Math.pow(rng(),1/shape);
 const d=shape-1/3,c=1/Math.sqrt(9*d);
 for(;;){const x=normal(rng);let v=1+c*x;if(v<=0)continue;v=v*v*v;const u=rng();if(u<1-.0331*x**4||Math.log(u)<.5*x*x+d*(1-v+Math.log(v)))return d*v;}
}
function randomBinomial(n,p,rng){let y=0;for(let i=0;i<n;i++)if(rng()<p)y++;return y;}
function randomBeta(a,b,rng){
 // Log-space Johnk sampling avoids double underflow when both shapes are tiny.
 if(a<1&&b<1)for(;;){const x=Math.log(rng())/a,y=Math.log(rng())/b,top=Math.max(x,y);if(top+Math.log(Math.exp(x-top)+Math.exp(y-top))<=0)return logistic(x-y);}
 const x=gamma(a,rng),y=gamma(b,rng);return x/(x+y);
}
export function simulateBetaBinomial(denominators,p,rho,rng){
 const precision=rho>1e-6?(1-rho)/rho:Infinity;
 return denominators.map(n=>({n,y:randomBinomial(n,finite(precision)&&p>0&&p<1?randomBeta(p*precision,(1-p)*precision,rng):p,rng)}));
}
export function betaBinomialBootstrapTest(a,b,{resamples=1999,seed=20261211,onProgress=()=>{}}={}){
 const method=testLabels.beta_binomial,n=a.length,m=b.length;
 if(n<2||m<2)return unavailableTest('At least two usable plates per group are required.',method,n,m);
 if(!validCounts(a)||!validCounts(b))return unavailableTest('Each plate needs valid integer numerator and denominator counts.',method,n,m);
 const z=[...a,...b];if(z.every(r=>r.y===0)||z.every(r=>r.y===r.n))return unavailableTest('All plates have zero events, or all have the outcome; group probabilities and overdispersion cannot be jointly estimated.',method,n,m);
 const observed=betaBinomialComparison(a,b),full=observed.fullFit,nul=observed.nullFit,base={statistic:observed.statistic,dispersion:full.rho,beta_binomial_rho:full.rho,null_rho:nul.rho,null_probability:nul.probabilities[0],model_probability_a:full.probabilities[0],model_probability_b:full.probabilities[1],model_difference:100*(full.probabilities[1]-full.probabilities[0]),fit_converged:observed.converged,fit_retries:observed.fit_retries,fit_boundary:full.boundary,inference:'Parametric bootstrap of the two-group likelihood ratio; common plate-level beta dispersion; fixed observed denominators'};
 if(!observed.converged)return {...unavailableTest('The beta-binomial fit did not converge reliably.',method,n,m),...base};
 const B=simulationCount(resamples),rng=randomStream(seed),p=nul.probabilities[0];let exceed=0,fitRetries=0;
 for(let r=0;r<B;r++){
  const sample=simulateBetaBinomial(z.map(row=>row.n),p,nul.rho,rng);
  const fit=betaBinomialComparison(sample.slice(0,n),sample.slice(n),{starts:[nul.rho||.001],maxIterations:400});
  fitRetries+=fit.fit_retries;
  if(!fit.converged)return {...unavailableTest('A simulated beta-binomial fit did not converge after retrying the same data; the bootstrap is incomplete.',method,n,m),...base,resamples_completed:r,bootstrap_failures:1,bootstrap_fit_retries:fitRetries,seed};
  if(fit.statistic>=observed.statistic-1e-7)exceed++;
  if((r+1)%25===0)onProgress(r+1,B);
 }
 const mc=mcSummary(exceed,B);return result(method,n,m,mc.p,{...base,...mc,seed,resamples_completed:B,bootstrap_fit_retries:fitRetries,bootstrap_failures:0});
}
export function runAdvancedTest(payload,onProgress){const options={resamples:payload.resamples,seed:payload.seed,onProgress};return payload.method==='beta_binomial'?betaBinomialBootstrapTest(payload.a,payload.b,options):rankPermutationTest(payload.a,payload.b,options);}

// Use the functions already loaded with the page to create an import-free
// worker. Calculations then need no further connection to the local server.
// Serializing these same functions avoids maintaining a second copy of the math.
export function resamplingWorkerSource(){
 const functions={mean,logGamma,significance,unavailableTest,result,validCounts,binLog,randomStream,simulationCount,mcSummary,rankPermutationTest,logit,logistic,minimize,betaBinomialFit,betaBinomialComparison,normal,gamma,randomBinomial,randomBeta,simulateBetaBinomial,betaBinomialBootstrapTest,runAdvancedTest};
 return `const finite=Number.isFinite;const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));const testLabels=${JSON.stringify(testLabels)};\n`
  +Object.entries(functions).map(([name,fn])=>`const ${name}=${fn.toString()};`).join('\n')
  +`\nself.onmessage=event=>{const {key,payload}=event.data;try{const result=runAdvancedTest(payload,(done,total)=>self.postMessage({key,progress:{done,total}}));self.postMessage({key,result});}catch(error){self.postMessage({key,error:error.message||String(error)});}};`;
}
