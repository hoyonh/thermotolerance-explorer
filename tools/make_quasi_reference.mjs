import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCsv} from '../dist/js/csv.js';
import {normaliseData} from '../dist/js/data.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), cases=[];
for(const [file,source] of [['skku_manuscript.csv','SKKU'],['skku_all_through_2026-07-25.csv','SKKU'],['jhu_frontiers2020_subset.csv','JHU']]){
 const rows=normaliseData(readCsv(readFileSync(path.join(root,'dist/data',file),'utf8')),source).rows.filter(r=>r.standard_included), strata=new Map();
 for(const r of rows){const k=JSON.stringify([r.culture,r.bacteria,r.config,r.sync,r.hours]);if(!strata.has(k))strata.set(k,[]);strata.get(k).push(r);}
 for(const [stratum,z] of strata){const groups=[...new Set(z.map(r=>r.genotype))].sort();if(groups.length<2)continue;const ref=groups.includes('wild type')?'wild type':groups[0];
  for(const comparison of groups.filter(g=>g!==ref))cases.push({case_id:'c'+cases.length,dataset:file,stratum,reference:ref,comparison,a:z.filter(r=>r.genotype===ref).map(({alive,dead})=>({alive,dead})),b:z.filter(r=>r.genotype===comparison).map(({alive,dead})=>({alive,dead}))});
 }
}
for(const [name,a,b] of [
 ['dispersion floor',[{alive:10,dead:10},{alive:10,dead:10}],[{alive:15,dead:5},{alive:15,dead:5}]],
 ['overdispersion',[{alive:0,dead:20},{alive:20,dead:0},{alive:7,dead:13}],[{alive:1,dead:19},{alive:19,dead:1},{alive:18,dead:2}]],
 ['boundary group',[{alive:20,dead:0},{alive:20,dead:0}],[{alive:10,dead:10},{alive:12,dead:8}]],
 ['opposite boundaries',[{alive:20,dead:0},{alive:20,dead:0}],[{alive:0,dead:20},{alive:0,dead:20}]],
 ['no deaths',[{alive:20,dead:0},{alive:20,dead:0}],[{alive:20,dead:0},{alive:20,dead:0}]],
 ['no survivors',[{alive:0,dead:20},{alive:0,dead:20}],[{alive:0,dead:20},{alive:0,dead:20}]],
 ['zero residual df',[{alive:10,dead:10}],[{alive:15,dead:5}]],
 ['very small tail',[{alive:1000,dead:0},{alive:1000,dead:0}],[{alive:0,dead:1000},{alive:0,dead:1000}]]
])cases.push({case_id:'c'+cases.length,dataset:name,a,b});
mkdirSync(path.join(root,'tests/fixtures'),{recursive:true});
writeFileSync(path.join(root,'tests/fixtures/quasi-cases.json'),JSON.stringify(cases));
const csv=['case_id,g,alive,dead'];for(const c of cases)for(const [g,rows]of [[0,c.a],[1,c.b]])for(const r of rows)csv.push(`${c.case_id},${g},${r.alive},${r.dead}`);
const input=path.join(root,'tests/fixtures/quasi-input.csv'),output=path.join(root,'tests/fixtures/quasi-reference.json'),helper=path.resolve(process.argv[2]||path.join(root,'../scripts/plot_functions.R'));
writeFileSync(input,csv.join('\n')+'\n');
const hash=createHash('sha256').update(readFileSync(helper)).digest('hex');
const r=spawnSync('Rscript',['--vanilla',path.join(root,'tools/quasi_reference.R'),input,output,helper,hash],{encoding:'utf8',maxBuffer:1024*1024});if(r.status!==0)throw Error(r.stderr||r.stdout);console.log(`R reference generated for ${cases.length} real and boundary comparisons; helper SHA256 ${hash}`);
