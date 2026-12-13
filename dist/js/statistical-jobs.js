// Resampling stays off the UI thread. Cached results are keyed by exact inputs,
// procedure, simulation count and seed; a changed selection cannot reuse a P
// value from different observations. Pure analysis can read this cache in Node.
import {testLabels,unavailableTest,resamplingWorkerSource} from './resampling-tests.js';
const cache=new Map(),listeners=new Set(),waiters=new Set(),pinned=new Map();let desired=new Map(),active=null;
let workerURL=null;
export const cachedStatisticalResult=key=>cache.get(key);
export function storeStatisticalResult(key,result){cache.set(key,result);}
export function onStatisticalJobUpdate(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
const emit=(key,progress=null)=>{for(const fn of listeners)fn(key,progress);};
function settle(){for(const waiter of [...waiters])if(waiter.keys.every(key=>cache.has(key))){waiters.delete(waiter);for(const key of waiter.keys){const p=pinned.get(key);if(p&&--p.references===0)pinned.delete(key);}waiter.resolve();}}
function pump(){
 const wanted=new Map([...desired,...[...pinned].map(([key,p])=>[key,p.job])]);
 if(active&&!wanted.has(active.job.key)){active.worker.terminate();active=null;}
 if(active)return;
 const job=[...wanted.values()].find(job=>!cache.has(job.key));if(!job){settle();return;}
 const failed=reason=>({...unavailableTest(reason,testLabels[job.payload.method],job.payload.a.length,job.payload.b.length),resampling_key:job.key});
 if(typeof Worker==='undefined'){cache.set(job.key,failed('Background statistical calculation is unavailable in this browser.'));settle();emit(job.key);pump();return;}
 let worker;try{
  if(!workerURL)workerURL=URL.createObjectURL(new Blob([resamplingWorkerSource()],{type:'text/javascript'}));
  worker=new Worker(workerURL);
 }catch(error){cache.set(job.key,failed('Could not start the background statistical calculation: '+error.message));settle();emit(job.key);pump();return;}
 active={job,worker};
 const finish=result=>{if(active?.worker!==worker)return;cache.set(job.key,result);worker.terminate();active=null;settle();emit(job.key);pump();};
 worker.onmessage=event=>{if(active?.worker!==worker||event.data.key!==job.key)return;if(event.data.progress){emit(job.key,event.data.progress);return;}finish(event.data.result||failed(event.data.error||'Statistical calculation failed.'));};
 worker.onerror=event=>{event.preventDefault();finish(failed('Statistical calculation failed: '+(event.message||'background worker error')));};
 worker.postMessage(job);
}
export function scheduleStatisticalJobs(jobs=[]){desired=new Map(jobs.map(job=>[job.key,job]));pump();}
export async function waitForStatisticalJobs(jobs=[]){
 const missing=jobs.filter(job=>!cache.has(job.key));if(!missing.length)return;
 await new Promise(resolve=>{for(const job of missing){const p=pinned.get(job.key);if(p)p.references++;else pinned.set(job.key,{job,references:1});}waiters.add({keys:missing.map(job=>job.key),resolve});pump();});
}
