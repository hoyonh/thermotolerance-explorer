import {runAdvancedTest} from './resampling-tests.js';
self.onmessage=event=>{
 const {key,payload}=event.data;
 try{const result=runAdvancedTest(payload,(done,total)=>self.postMessage({key,progress:{done,total}}));self.postMessage({key,result});}
 catch(error){self.postMessage({key,error:error.message||String(error)});}
};
