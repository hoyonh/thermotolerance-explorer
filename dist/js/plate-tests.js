// Reused from the MAD viewer (11 December 2026); independent of its data model.
// Two-sided tests, checked against R 4.5.2. No dependencies or changes to data.
// The beta continued fraction follows the existing Thermo viewer rcompat helper.
const finite=Number.isFinite;
export const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:NaN;
const variance=x=>{const m=mean(x);return x.reduce((a,b)=>a+(b-m)**2,0)/(x.length-1);};
export function logGamma(x){
 const c=[76.18009172947146,-86.50532032941677,24.01409824083091,-1.231739572450155,.001208650973866179,-.000005395239384953];
 let y=x,t=x+5.5,s=1.000000000190015;t-=(x+.5)*Math.log(t);for(const k of c)s+=k/++y;
 return -t+Math.log(2.5066282746310005*s/x);
}
function betaCf(a,b,x){
 const tiny=1e-300;let c=1,d=1-(a+b)*x/(a+1);if(Math.abs(d)<tiny)d=tiny;d=1/d;let h=d;
 for(let m=1;m<=500;m++){
  const m2=2*m;let aa=m*(b-m)*x/((a+m2-1)*(a+m2));
  d=1+aa*d;if(Math.abs(d)<tiny)d=tiny;c=1+aa/c;if(Math.abs(c)<tiny)c=tiny;d=1/d;h*=d*c;
  aa=-(a+m)*(a+b+m)*x/((a+m2)*(a+m2+1));d=1+aa*d;if(Math.abs(d)<tiny)d=tiny;c=1+aa/c;if(Math.abs(c)<tiny)c=tiny;d=1/d;
  const delta=d*c;h*=delta;if(Math.abs(delta-1)<1e-14)break;
 }return h;
}
export function betaI(a,b,x){
 if(x<=0)return 0;if(x>=1)return 1;
 const v=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));
 return x<(a+1)/(a+b+2)?v*betaCf(a,b,x)/a:1-v*betaCf(b,a,1-x)/b;
}
export function tProbability(t,df){if(!(df>0)||Number.isNaN(t))return NaN;return Math.max(0,Math.min(1,betaI(df/2,.5,df/(df+t*t))));}
function tCritical(df){let lo=0,hi=1;while(tProbability(hi,df)>.05)hi*=2;for(let i=0;i<75;i++){const m=(lo+hi)/2;if(tProbability(m,df)>.05)lo=m;else hi=m;}return (lo+hi)/2;}
// Q(1/2,z^2/2) is the two-sided normal tail; avoids cancellation in tiny P.
export function normalTwoSided(z){
 const x=z*z/2,a=.5;if(x===0)return 1;if(!finite(x))return 0;
 const scale=Math.exp(-x+a*Math.log(x)-logGamma(a));
 if(x<a+1){let s=1/a,delta=s,ap=a;for(let i=0;i<500;i++){ap++;delta*=x/ap;s+=delta;if(Math.abs(delta)<Math.abs(s)*1e-15)break;}return Math.max(0,1-s*scale);}
 let b=x+1-a,c=1e300,d=1/b,h=d;
 for(let i=1;i<500;i++){const an=-i*(i-a);b+=2;d=an*d+b;if(Math.abs(d)<1e-300)d=1e-300;c=b+an/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;const delta=d*c;h*=delta;if(Math.abs(delta-1)<1e-15)break;}
 return Math.max(0,Math.min(1,scale*h));
}
export function significance(p){return !finite(p)?'—':p<.001?'***':p<.01?'**':p<.05?'*':'NS';}
const unavailable=(reason,method,nA,nB=0)=>({status:'unavailable',reason,method,n_a:nA,n_b:nB,p_value:null,symbol:'—',statistic:null,df:null,ci_low:null,ci_high:null});
export function welchTest(a,b){
 a=a.filter(finite);b=b.filter(finite);const method="Welch's t-test",n=a.length,m=b.length;
 if(n<2||m<2)return unavailable('At least two usable observations per group are required.',method,n,m);
 const ma=mean(a),mb=mean(b),va=variance(a)/n,vb=variance(b)/m,se=Math.sqrt(va+vb),difference=mb-ma;
 if(!finite(se)||se<10*Number.EPSILON*Math.max(Math.abs(ma),Math.abs(mb))||se===0)return unavailable('The observations are essentially constant; a t-test cannot estimate its standard error.',method,n,m);
 const df=(va+vb)**2/(va*va/(n-1)+vb*vb/(m-1)),statistic=difference/se,p=tProbability(statistic,df),half=tCritical(df)*se;
 return {status:'available',reason:'',method,n_a:n,n_b:m,p_value:p,symbol:significance(p),statistic,df,mean_difference:difference,ci_low:difference-half,ci_high:difference+half};
}
function rankExact(n,m,u){
 const N=n+m,maxSum=n*(2*N-n+1)/2,dp=Array.from({length:n+1},()=>new Float64Array(maxSum+1));dp[0][0]=1;
 for(let r=1;r<=N;r++)for(let k=Math.min(n,r);k>=1;k--)for(let s=Math.min(maxSum,k*(2*r-k+1)/2);s>=r;s--)dp[k][s]+=dp[k-1][s-r];
 const baseline=n*(n+1)/2;let total=0,tail=0;
 for(let s=baseline;s<=maxSum;s++){const count=dp[n][s];total+=count;if(u<=n*m/2?s-baseline<=u:s-baseline>=u)tail+=count;}
 return Math.min(1,2*tail/total);
}
export function rankSumTest(a,b){
 a=a.filter(finite);b=b.filter(finite);const n=a.length,m=b.length,N=n+m,method='Wilcoxon rank-sum test';
 if(n<2||m<2)return unavailable('At least two usable observations per group are required.',method,n,m);
 const sorted=[...a.map(v=>({v,a:true})),...b.map(v=>({v,a:false}))].sort((x,y)=>x.v-y.v);
 let rankA=0,ties=0;
 for(let i=0;i<N;){let j=i+1;while(j<N&&sorted[j].v===sorted[i].v)j++;const rank=(i+j+1)/2,t=j-i;ties+=t*t*t-t;for(let k=i;k<j;k++)if(sorted[k].a)rankA+=rank;i=j;}
 const u=rankA-n*(n+1)/2,v=n*m/12*(N+1-ties/(N*(N-1)));
 if(!(v>0))return unavailable('All usable values are identical; a rank-sum P value is undefined.',method,n,m);
 const exact=n<50&&m<50&&ties===0,center=u-n*m/2,z=(center-Math.sign(center)*.5)/Math.sqrt(v),p=exact?rankExact(n,m,u):normalTwoSided(Math.abs(z));
 return {status:'available',reason:'',method:method+(exact?' (exact)':' (tie-adjusted normal approximation, continuity corrected)'),n_a:n,n_b:m,p_value:p,symbol:significance(p),statistic:u,df:null,mean_difference:mean(b)-mean(a),ci_low:null,ci_high:null};
}
