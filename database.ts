function validDate(d:any){
 return /^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
}
function integer(n:any,max=1000000){return Number.isSafeInteger(n)&&n>=0&&n<=max}
function valid(r:any){
 return r&&['partial','purchase','return','pending','unknown','refund','cancelled'].includes(r.kind)&&
 validDate(r.day)&&integer(r.quantity)&&((r.kind==='partial'||r.kind==='return'||r.kind==='cancelled')&&r.yen===null||integer(r.yen,10000000000))&&
 [r.order,r.product,r.asin,r.status,r.key].every((s,i)=>typeof s==='string'&&s.length<=[60,600,30,100,1200][i])&&r.key&&r.order
}
function repository(db:any,owner:string,site:string){
 const q=(sql:string,...args:any[])=>db.prepare(sql).bind(owner,...args)
 const all=async(sql:string,...args:any[])=>(await q(sql,...args).all()).results
 const history=()=>all('SELECT imported,skipped,ignored,records FROM imports WHERE owner=? ORDER BY rowid DESC LIMIT 8')
 async function status(){
  const [s]=await all(`SELECT count(*) count,count(case when kind='partial' then 1 end) incompleteLines,
  count(case when kind='cancelled' then 1 end) cancellations,min(day) first,max(day) last,
  count(distinct case when kind='purchase' then order_id end) orders,
  sum(case when kind='purchase' then quantity else 0 end) items,
  count(case when kind='refund' then 1 end) refunds,
  count(case when kind='unknown' then 1 end) unresolved FROM ledger WHERE owner=?`)
  const imports=await history()
  return {...s,...imports[0],imports,source:'Saved exports only',importUrl:site,
   coverage:'Dates are observed bounds. Gaps, missing refunds, unsupported files and skipped records can affect totals. No live Amazon access.'}
 }
 async function write(path:string,b:any){
  if(path==='/delete'&&b.confirm==='DELETE'){
   await db.batch(['ledger','imports','staging','source_pages'].map(t=>q('DELETE FROM '+t+' WHERE owner=?')))
   return true
  }
  const job=b.snapshot
  if(!/^[a-f0-9-]{36}$/.test(job))return false
  if(path==='/source'){
   const {file,part,headers,title,records,original}=b
   if(!integer(file,3000)||!integer(part)||!Array.isArray(headers)||!headers.length||headers.length>60||
   !headers.every(h=>typeof h==='string'&&h.length<=100)||typeof title!=='string'||title.length>128||
   !Array.isArray(records)||records.length>50||!records.every(row=>Array.isArray(row)&&row.length===headers.length&&row.every(v=>typeof v==='string'&&v.length<=1500))||
   !(original===null||typeof original==='string'&&original.length<=50000)||JSON.stringify(b).length>200000)return false
   await q(`INSERT INTO source_pages(owner,job,file_no,part,title,headers,records,original)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE NOT EXISTS(SELECT 1 FROM imports WHERE owner=?1 AND job=?2)
    ON CONFLICT(owner,job,file_no,part) DO UPDATE SET records=excluded.records,original=excluded.original`,job,file,part,title,JSON.stringify(headers),JSON.stringify(records),original).run()
   return true
  }
  if(path==='/stage'){
   if(!integer(b.offset)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>30||!b.rows.every(valid))return false
   await db.batch([q('DELETE FROM source_pages WHERE owner=?1 AND created<unixepoch()-86400 AND NOT EXISTS(SELECT 1 FROM imports i WHERE i.owner=?1 AND i.job=source_pages.job)'),
   q('DELETE FROM staging WHERE owner=? AND created<unixepoch()-86400'),
   q(`INSERT OR REPLACE INTO staging(owner,job,pos,payload) SELECT ?,?,?+key,value FROM json_each(?)`,job,b.offset,JSON.stringify(b.rows))])
   return true
  }
  if(b.parts!==undefined){
   const [m]=await all('SELECT count(*) n FROM source_pages WHERE owner=? AND job=?',job)
   if(m.n!==b.parts)return false
  }
  if(path!=='/commit'||!integer(b.count)||(!b.count&&!b.parts)||!integer(b.ignored)||!integer(b.skipped))return false
  if(!b.count){
   const res=await q("INSERT INTO imports(owner,job,imported,skipped,ignored,records) VALUES(?,?,datetime('now'),?,?,0)",job,b.skipped,b.ignored).run()
   return res.meta.changes===1
  }
  // The guard, merge and removal share a D1 batch transaction.
  const [result]=await db.batch([
   q(`INSERT INTO imports SELECT ?1,?2,datetime('now'),?3,?4,count(*) FROM staging
     WHERE owner=?1 AND job=?2 HAVING count(*)=?5 AND min(pos)=0 AND max(pos)=?5-1`,job,b.skipped,b.ignored,b.count),
   q(`INSERT OR REPLACE INTO ledger SELECT owner,payload->>'key',payload->>'kind',payload->>'day',
   payload->>'order',payload->>'product',payload->>'asin',payload->>'quantity',payload->>'yen',payload->>'status'
   FROM staging WHERE owner=?1 AND job=?2 AND EXISTS(SELECT 1 FROM imports WHERE owner=?1 AND job=?2)
   ORDER BY CASE payload->>'kind' WHEN 'refund' THEN 2 WHEN 'cancelled' THEN 2 ELSE 1 END,pos`,job),
   q('DELETE FROM staging WHERE owner=? AND job=?',job)])
  return result.meta.changes===1
 }
 async function query(name:string,a:any){
  return explore(db,owner,name,a,await status())
 }
 const archives=()=>all(`SELECT p.job,file_no,title,i.imported FROM source_pages p JOIN imports i USING(owner,job) WHERE p.owner=? AND p.part=0 AND original IS NOT NULL ORDER BY i.rowid DESC`)
 const restore=(job:string,file:number)=>all(`SELECT original FROM source_pages JOIN imports USING(owner,job) WHERE owner=? AND job=? AND file_no=? AND original IS NOT NULL ORDER BY part`,job,file)
 return {status,write,query,archives,restore}
}
