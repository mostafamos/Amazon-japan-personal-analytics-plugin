const el=id=>document.getElementById(id),files=el('files'),save=el('save'),report=el('report')
let preview
async function api(path,data){
 const response=await fetch('/'+path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Import':'snapshot'},body:JSON.stringify(data)}:{})
 if(!response.ok)throw Error()
 return response.json()
}
async function refresh(){
 const s=await api('status')
 showArchives().catch(()=>el('archives').textContent='Archive listing unavailable.')
 el('history').textContent=s.imports.map(i=>i.imported+' UTC · '+i.records+' records · '+i.skipped+' skipped').join(' | ')||'No imports yet.'
 el('summary').textContent=s.count?s.count+' rows · '+s.first+' to '+s.last+' · '+s.orders+' orders · '+s.items+' items · '+s.refunds+' completed refunds · Saved '+s.imported.slice(0,10)+' UTC. '+s.skipped+' skipped rows and '+s.ignored+' unsupported files.':'No records saved yet.'
 if(!s.count&&s.imports.length)el('summary').textContent='Source data saved. Use list_datasets in ChatGPT to inspect the source tables.'
 if(s.count&&(!s.orders||s.incompleteLines||s.unresolved))el('summary').textContent+=' '+s.cancellations+' cancelled lines · '+s.incompleteLines+' incomplete lines · '+s.unresolved+' unconfirmed refunds. '+(!s.orders?'No complete purchase lines. Select the same ZIP again to check its fields.':'Review coverage before using totals.')
}
refresh().catch(()=>el('summary').textContent='Database unavailable. Reload to retry.')
files.onchange=async()=>{
 files.disabled=true;save.disabled=true;el('bar').hidden=false;el('bar').removeAttribute('value');report.textContent='Reading locally…'
 try{
  const list=[]
  let remaining=48*1024*1024
  for(const f of files.files){
   if(f.size>64*1024*1024)throw Error()
   for(const entry of await extract(await f.arrayBuffer())){
    if((remaining-=entry.body.length)<0)throw Error()
    list.push(entry)
   }
  }
  review(list)
 }catch{report.textContent='Unable to read this file. Use unencrypted ZIPs up to 64 MiB each, with up to 48 MiB of supported data combined.'}
 finally{files.disabled=false;el('backup').disabled=false;el('archives').inert=false;el('bar').hidden=true}
}
save.onclick=async()=>{
 save.disabled=true;files.disabled=true;el('backup').disabled=true;el('archives').inert=true
 try{
  const {rows,skipped,ignored}=preview,snapshot=crypto.randomUUID()
  for(let i=0;i<rows.length;i+=30){
   el('bar').hidden=false;el('bar').max=rows.length;el('bar').value=i
   report.textContent='Saving '+i+' of '+rows.length+' records…'
   await api('stage',{snapshot,offset:i,rows:rows.slice(i,i+30)})
  }
  let parts=0
  el('bar').removeAttribute('value')
  for await(const part of sourceParts(snapshot,preview.sources)){
   report.textContent='Saving source data · '+part.title+' · part '+(part.part+1)
   await api('source',part);parts++
  }
  await api('commit',{snapshot,skipped,ignored,count:rows.length,parts})
  report.textContent='Saved. Your MCP tools can query this dataset.'
  await refresh()
 }catch{report.textContent='Could not confirm save. Reload and check the saved dataset.'}
 finally{files.disabled=false;el('backup').disabled=false;el('archives').inert=false;el('bar').hidden=true}
}
el('erase').onclick=async()=>{
 if(files.disabled)return
 if(prompt('Remove all saved records and import history? Type DELETE to confirm.')!=='DELETE')return
 try{await api('delete',{confirm:'DELETE'});location.reload()}catch{report.textContent='Deletion could not be confirmed.'}
}
async function* sourceParts(snapshot,sources){
 for(const [file,source] of sources.entries()){
  const {title,headers,records}=source
  const text=el('backup').checked?source.original:null
  let index=0,pos=0,part=0
  while(index<records.length||pos<(text?.length||0)){
   const rows=[]
   let size=0
   while(index<records.length&&rows.length<50){
    const n=JSON.stringify(records[index]).length
    if(rows.length&&size+n>70000)break
    rows.push(records[index++]);size+=n
   }
   const original=text&&pos<text.length?text.slice(pos,pos+32000):null
   pos+=32000
   yield {snapshot,file,part:part++,title,headers,records:rows,original}
  }
 }
}
async function showArchives(){
 const container=el('archives')
 container.replaceChildren()
 for(const file of await api('archives')){
  const b=document.createElement('button')
  b.textContent='Reopen '+file.title+' · '+file.imported
  b.onclick=async()=>{
   try{
    const parts=await api('restore?job='+encodeURIComponent(file.job)+'&file='+file.file_no)
    if(!parts.length)throw Error()
    review([{name:file.title,body:parts.map(r=>r.original).join('')}])
   }catch{report.textContent='Could not reopen this backup.'}
  }
  container.append(b)
 }
}

function review(list){
  preview=parse(list)
  const details=el('diagnostics')
  details.replaceChildren()
  for(const item of preview.diagnostics){
   const d=document.createElement('details'),summary=document.createElement('summary'),p=document.createElement('p')
   summary.textContent=item.file+' · '+Object.entries(item.reasons).map(([k,n])=>n+' '+k).join(', ')
   p.textContent='Column names · '+item.headers.join(' | ')
   d.append(summary,p);details.append(d)
  }
  const {rows,skipped,ignored}=preview
  const dates=rows.map(r=>r.day).sort()
  report.textContent=(rows.length?dates[0]+' to '+dates.at(-1):'No supported rows')+'\n'+['purchase','partial','cancelled','refund','pending','unknown','return'].map(k=>rows.filter(r=>r.kind===k).length+' '+k).join(' · ')+'\n'+skipped+' skipped or duplicate rows · '+ignored+' unsupported files. Only completed refunds reduce spending.'
  if(!rows.some(r=>r.kind==='purchase'))report.textContent+='\nNo complete purchase lines detected. Expand the file diagnostics below to check why.'
  save.disabled=!rows.length&&!preview.sources.some(s=>s.records.length)
  report.textContent+='\n'+preview.sources.length+' queryable source tables. Select Save to import.'
  el('sources').textContent=preview.sources.map(s=>s.title+' · '+s.records.length+' rows').join('\n')
}
