import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'

import {extract,parse} from './importer.js'
const sqlite=new DatabaseSync(':memory:')
sqlite.exec(readFileSync('drizzle/0000_exports.sql','utf8'))
sqlite.exec(readFileSync('drizzle/0001_sources.sql','utf8'))
const DB={
 prepare(sql){
  const stmt=sqlite.prepare(sql)
  return {bind(...args){
   const params=sql.includes('?1')?[Object.fromEntries(args.map((v,i)=>['?'+(i+1),v]))]:args
   return {all:()=>({results:stmt.all(...params)}),run:()=>({meta:stmt.run(...params)})}
  }}
 },
 batch(stmts){sqlite.exec('BEGIN');try{const r=stmts.map(s=>s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}
}
import assert from 'node:assert/strict'
import worker from './dist/server/index.js'
async function call(method:string,params={},auth=true){
 const r=await worker.fetch(new Request('https://localhost/mcp',{method:'POST',headers:auth?{'oai-authenticated-user-id':'fixture'}:{},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),{DB})
 return auth?(await r.json()).result:r.status
}
assert.equal(await call('tools/list',{},false),401)
assert.ok((await call('server/discover')).capabilities.tools)
const list=(await call('tools/list')).tools
assert.deepEqual(list.map(t=>t.name),['list_datasets','describe_table','preview_records','execute_readonly_sql'])
assert.match((await call('initialize')).instructions,/amazon-analytics/)
assert.equal(await call('tools/call',{name:'unregistered'}),undefined)
const buf=readFileSync('fixture.zip')
const files=await extract(Uint8Array.from(buf).buffer)
const parsed=parse([...files,...files])
assert.equal(parsed.rows.length,4)
assert.equal(parsed.skipped,4)
async function api(path,body=null,owner='fixture'){
 return worker.fetch(new Request('https://localhost/'+path,{headers:{'oai-authenticated-user-id':owner,Origin:'https://localhost','X-Import':'snapshot'},method:body?'POST':'GET',body:body?JSON.stringify(body):null}),{DB})
}
for(const count of [4,5,4]){
 const snapshot=crypto.randomUUID()
 assert.equal((await api('stage',{snapshot,offset:0,rows:parsed.rows})).status,200)
 assert.equal((await api('commit',{snapshot,count,skipped:4,ignored:0})).status,count===4?200:400)
 assert.equal((await (await api('status')).json()).count,4)
}
assert.equal((await (await api('status',null,'other')).json()).count,0)
async function tool(name,args={}){
 const r=await call('tools/call',{name,arguments:args})
 assert.equal(r.isError,false,r.content[0].text)
 return JSON.parse(r.content[0].text)
}
const report=await tool('execute_readonly_sql',{sql:"SELECT substr(day,1,4) AS yr,sum(case when kind='purchase' then yen when kind='refund' then -yen else 0 end) AS net FROM ledger GROUP BY yr ORDER BY yr"})
assert.deepEqual(report.rows,[{yr:'2022',net:300},{yr:'2026',net:1200}])
assert.equal((await api('delete',{confirm:'DELETE'})).status,200)
assert.equal((await (await api('status')).json()).count,0)
console.log('ZIP, mixed formats, Tokyo dates, atomic import, isolation, SQL tools and deletion passed')
const retry=parse([{name:'Retail.OrderHistory.1.csv',body:'Order ID,Order Date,Product Name,Order Status,Quantity Ordered,Total Owed (JPY)\nA,2022-10-01,本,Shipped,２,￥３００\nB,2022-10-02,茶,Shipped,,\nC,2022-10-03,豆,Cancelled,0,'}])
assert.deepEqual(retry.rows.map(r=>r.kind),['purchase','partial','cancelled'])
assert.equal(retry.diagnostics[0].reasons['Missing quantity and line total'],1)
assert.equal(retry.rows[0].yen,300)
const snapshot=crypto.randomUUID()
assert.equal((await api('stage',{snapshot,offset:0,rows:retry.rows.slice(1)})).status,200)
assert.equal((await api('commit',{snapshot,count:2,skipped:0,ignored:0})).status,200)
const quality=await tool('execute_readonly_sql',{sql:"SELECT count(*) AS lines,count(yen) AS priced FROM ledger WHERE kind='partial'"})
assert.deepEqual(quality.rows,[{lines:1,priced:0}])
const batch=crypto.randomUUID()
const sourceFixture=parse([{name:'Orders.csv',body:'Order ID,Product Name,Unit Price,Shipping Address,Order Date,Quantity,Total Owed\nX,Tea,300,SECRET,2026-01-01,2,600\nY,Milk,100,SECRET,2026-01-02,1,100'}])
const src=sourceFixture.sources[0]
assert.ok(!src.headers.includes('Shipping Address'))
assert.equal((await api('source',{snapshot:batch,file:0,part:0,...src})).status,200)
assert.equal((await tool('list_datasets')).datasets.length,1)
assert.equal((await api('stage',{snapshot:batch,offset:0,rows:sourceFixture.rows})).status,200)
assert.equal((await api('commit',{snapshot:batch,count:2,parts:1,skipped:0,ignored:0})).status,200)
const discovery=await tool('list_datasets')
assert.equal(discovery.importUrl,'https://localhost')
assert.equal(discovery.workflow.instructions,readFileSync('skills/amazon-analytics/SKILL.md','utf8'))
assert.equal(discovery.workflow.source,'MCP list_datasets')
const tables=discovery.datasets
assert.equal(tables.length,2)
const table=tables[1].table
assert.equal((await tool('describe_table',{table})).columns.c2,'TEXT · Unit Price')
assert.equal((await tool('preview_records',{table})).rows.length,2)
assert.equal((await (await api('restore?job='+batch+'&file=0',null,'other')).json()).length,0)
assert.equal((await (await api('restore?job='+batch+'&file=0')).json())[0].original,src.original)
sqlite.exec("INSERT INTO ledger VALUES ('other','other','purchase','2026-01-02','secret','secret','secret',20,30000,'Closed')")
const ask=(sql,params={})=>tool('execute_readonly_sql',{sql,...params})
assert.deepEqual((await ask("SELECT strftime('%Y-%m',day) AS month, count(distinct order_id) AS orders, sum(quantity) AS items, sum(yen) AS gross FROM ledger WHERE kind='purchase' AND day BETWEEN '2026-01-01' AND '2026-12-31' GROUP BY month HAVING sum(yen)>0 ORDER BY month")).rows,[{month:'2026-01',orders:2,items:3,gross:700}])
assert.equal((await ask("SELECT SUM(CASE WHEN kind IN ('purchase','partial') THEN yen ELSE 0 END) AS spent FROM ledger")).rows[0].spent,700)
assert.equal((await ask('SELECT sum(cast(c2 as integer)) AS prices FROM '+table)).rows[0].prices,400)
assert.equal((await ask('SELECT * FROM ledger ORDER BY day LIMIT 2',{limit:1})).nextCursor,'1')
assert.equal((await ask('SELECT * FROM ledger ORDER BY day LIMIT 2',{cursor:'1'})).nextCursor,null)
assert.equal((await ask('SELECT * FROM ledger WHERE 1=1')).rows.length,4)
for(const sql of ['SELECT owner FROM ledger','DROP TABLE ledger','SELECT * FROM imports','SELECT original FROM '+table,'SELECT * FROM ledger; DELETE FROM ledger','SELECT * FROM ledger UNION SELECT * FROM ledger','SELECT * FROM ledger WHERE order_id IN (SELECT owner FROM ledger)','SELECT * FROM ledger JOIN imports','SELECT randomblob(500) FROM ledger','SELECT * FROM ledger --','SELECT * FROM sqlite_master','SELECT * FROM ledger WHERE 1) OR 1=1','SELECT * FROM ledger, ledger']){
 assert.ok((await call('tools/call',{name:'execute_readonly_sql',arguments:{sql}})).isError,sql)
}
assert.equal((await api('delete',{confirm:'DELETE'})).status,200)
assert.equal(sqlite.prepare('SELECT count(*) n FROM source_pages').get().n,0)
assert.equal(sqlite.prepare('SELECT count(*) n FROM ledger').get().n,1)
console.log('Four tools, SQL constraints, source projection, private backups, pagination and owner isolation passed')
