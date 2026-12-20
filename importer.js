// Parse locally so unrelated records and private columns never leave the browser.
export async function extract(buffer,depth=0,budget={bytes:48*1024*1024,entries:3000}){
 const v=new DataView(buffer), u=i=>v.getUint16(i,true), w=i=>v.getUint32(i,true)
 let end=v.byteLength-22
 while(end>=Math.max(0,v.byteLength-65557)&&w(end)!==0x06054b50)end--
 if(end<0||w(end)!==0x06054b50||u(end+10)>3000)throw Error('Unsupported ZIP')
 let p=w(end+16)
 if(depth>3||(budget.entries-=u(end+10))<0)throw Error("Too many entries")
 const files=[]
 for(let i=0;i<u(end+10);i++){
  if(w(p)!==0x02014b50)throw Error('Invalid ZIP')
  const name=new TextDecoder().decode(new Uint8Array(buffer,p+46,u(p+28)))
  const a=w(p+42),method=u(p+10),size=w(p+24),compressed=w(p+20),crc=w(p+16)
  p+=46+u(p+28)+u(p+30)+u(p+32)
  if(name.endsWith('/'))continue
  if(!/\.(csv|tsv|json|jsonl|ndjson|zip)$/i.test(name)){files.push({name,unsupported:true,body:''});continue}
  if((budget.bytes-=size)<0||w(a)!==0x04034b50||![0,8].includes(method)||u(a+6)&1)throw Error('Unsupported or large ZIP')
  const bytes=new Uint8Array(buffer,a+30+u(a+26)+u(a+28),compressed)
  const stream=new Blob([bytes]).stream()
  const reader=(method?stream.pipeThrough(new DecompressionStream('deflate-raw')):stream).getReader()
  let n=0,sum=-1
  const out=new Uint8Array(size)
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   out.set(value,n);n+=value.length
   for(const b of value){sum^=b;for(let k=0;k<8;k++)sum=(sum>>>1)^((sum&1)?0xedb88320:0)}
  }
  if(n!==size||(~sum>>>0)!==crc)throw Error('ZIP checksum mismatch')
  if(/\.zip$/i.test(name)){files.push(...await extract(out.buffer,depth+1,budget));continue}
  let body
  try{body=new TextDecoder('utf-8',{fatal:true}).decode(out)}catch{body=new TextDecoder('shift_jis',{fatal:true}).decode(out)}
  files.push({name,body})
 }
 return files
}
function csv(s,sep=','){
 const rows=[]
 let row=[],value='',quoted=false
 for(let i=0;i<=s.length;i++){
  const c=s[i]??'\n'
  if(c==='"'){
   if(quoted&&s[i+1]==='"'){value+='"';i++}else quoted=!quoted
  }else if(!quoted&&(c===sep||c==='\n')){
   row.push(value.trim());value=''
   if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
  }else value+=c
 }
 if(quoted)throw Error('Unclosed CSV field')
 const h=rows.shift()||[]
 return rows.map(r=>r.length===h.length?Object.fromEntries(h.map((k,i)=>[k,r[i]])):null)
}
function day(raw){
 const s=raw.normalize('NFKC').replace(/年|月|\//g,'-').replace('日','')
 if(/^\d{4}-\d\d-\d\d[T ].*(Z|[+-]\d\d:?\d\d)$/.test(s)&&Number.isFinite(Date.parse(s)))
  return new Date(Date.parse(s)+32400000).toISOString().slice(0,10)
 const m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/)
 if(!m)return ''
 const d=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
 return Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)?d:''
}
function money(s){
 const v=s.normalize('NFKC').replace(/[¥,円\s]|JPY/gi,'')
 return /^-?\d+(\.0+)?$/.test(v)?Number(v):null
}
export function parse(files){
 let skipped=0,ignored=0
 const rows=[],seen=new Set(),diagnostics=[],sources=[]
 function reject(info,reason){
  skipped++
  info.reasons[reason]=(info.reasons[reason]||0)+1
 }
 for(const {name,body,unsupported} of files){
  if(unsupported){ignored++;continue}
  let records
  try{
   const data=/\.json$/i.test(name)?JSON.parse(body):/\.(ndjson|jsonl)$/i.test(name)?body.split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x)):csv(body,/\.tsv$/i.test(name)?'\t':',')
   records=Array.isArray(data)?data:data.orders??data.refunds??data.returns??data.records
   if(!Array.isArray(records))throw Error()
  }catch{ignored++;continue}
  // Project shopping fields only. Full original text needs explicit private backup consent.
  const headers=[...new Set(records.flatMap(r=>Object.keys(r||{})))].filter(h=>
    /order|product|item|price|amount|total|quantity|qty|asin|currency|marketplace|date|status|refund|return|cost|tax|discount|charge|owed|promotion|point|fee|payment|paid|subtotal|shipping|unit|balance|注文|商品|数量|金額|合計|税|価格|額|割引|手数料|日付|返金|返品|通貨|ポイント|支払|送料|単価|個数/i.test(h)&&
    !/address|customer|recipient|email|phone|card|account|instrument|method|token|password|tracking|postal|message|buyer|contact|serial|license|payment.?id|住所|宛先|氏名|電話|カード|メール|支払方法|口座|配送先|届け先/i.test(h)).slice(0,60)
  if(headers.some(h=>/order.?id|order.?number|注文番号|注文id|refund.?id|asin/i.test(h))&&headers.length>=2){
   sources.push({title:name.split('/').pop().slice(0,128),headers:headers.map(h=>h.slice(0,100)),
    records:records.filter(Boolean).map(r=>headers.map(h=>String(r[h]??'').slice(0,1500))),
    original:/\.csv$/i.test(name)?body:null})
  }
  let relevant=false
  const info={file:name.split('/').pop().slice(0,100),reasons:{},headers:Object.keys(records.find(x=>x&&typeof x==='object')||{}).slice(0,60).map(h=>h.slice(0,70))}
  for(const record of records){
   const fields=new Map(Object.entries(record||{}).map(([k,v])=>[k.normalize('NFKC').toLowerCase().replace(/[\s_.\-()（）:：]/g,''),String(v??'').trim()]))
   const get=(...keys)=>keys.map(k=>fields.get(k)).find(Boolean)||''
   const order=get('orderid','amazonorderid','ordernumber','注文番号','注文id','注文識別番号')
   if(!order){reject(info,'Missing order ID or malformed record');continue}
   relevant=true
   const product=get('productname','producttitle','itemname','title','商品名','商品タイトル','品名','製品名','itemtitle','productdescription')
   const status=get('refundstatus','returnstatus','orderstatus','status','注文状況','返金状況','注文ステータス')
   const refund=get('refundamount','amountrefunded','refunddate','返金額','返金日')||/refund|return.?payment|返金/i.test(name)
   const returned=get('returndate','returnrequestdate','返品日')||/return|返品/i.test(name)
   let kind=refund?'refund':returned?'return':'purchase'
   if(kind==='refund'&&!/^(completed|refunded|success|successful|processed|issued|paid|完了|返金済み?|返金完了)$/i.test(status))
    kind=/pending|processing|保留|処理中/i.test(status)?'pending':'unknown'
   const date=day(refund?get('refunddate','refundissueddate','transactiondate','paymentdate','返金日','date'):returned?get('returndate','returnrequestdate','返品日','date'):get('orderdate','purchasedate','注文日','注文日時','orderdatetime','orderplaceddate','注文確定日'))
   if(kind==='purchase'&&/cancel|キャンセル/i.test(status))kind='cancelled'
   const qty=Number(get('quantity','itemquantity','quantityordered','orderedquantity','shipmentitemquantity','originalquantity','purchasequantity','qty','数量','個数','注文数量','商品数量','購入数量','商品の数量','注文個数','購入数','点数').normalize('NFKC').replace(/[個点]$/,'')||'0')
   const market=get('website','marketplace','marketplacename')
   if(market&&/amazon[.]/i.test(market)&&!/(^|[.])amazon[.]co[.]jp\/?$/i.test(market)){reject(info,'Other marketplace');continue}
   const currency=get('currency','currencycode','通貨','通貨コード').normalize('NFKC')
   let yen=refund?money(get('refundamount','amountrefunded','amount','返金額')):returned?null:money(get('totalowed','totalowedjpy','linetotal','itemtotal','itemtotaljpy','itemamount','合計金額','請求額','請求総額','支払総額','お支払い金額','お支払い合計','合計請求額','支払い合計','支払金額','商品合計額'))
   if(kind==='cancelled')yen=null
   if(refund&&yen!==null)yen=Math.abs(yen)
   if(!date){reject(info,'Unrecognized date');continue}
   if(currency&&!/^(JPY|円|日本円|¥|JPY日本円|日本円JPY)$/i.test(currency.replace(/[\s()]/g,''))){reject(info,'Unsupported currency');continue}
   if(!Number.isSafeInteger(qty)||qty<0||qty>1000000||order.length>60||product.length>600||status.length>100){reject(info,'Invalid quantity or field length');continue}
   if(kind==='purchase'){
    if(!product){reject(info,'Missing product name');continue}
    if(!qty||yen===null||yen<0){
     kind='partial'
     const reason=!qty?(yen===null?'Missing quantity and line total':'Missing quantity'):'Missing or invalid line total'
     info.reasons[reason]=(info.reasons[reason]||0)+1
     if(yen<0)yen=null
    }
   }
   if((refund&&yen===null)||yen>10000000000){reject(info,'Unrecognized amount');continue}
   const asin=get('asin')
   if(asin.length>30){reject(info,'Invalid ASIN');continue}
   const id=get(...(refund?['refundid','transactionid']:returned?['returnid']:['orderitemid','lineitemid']))
   const key=JSON.stringify([order,refund?'refund':returned?'return':'purchase',id||[date,asin,product,qty,refund?yen:null]])
   const row={kind,day:date,order,product,asin,quantity:qty,yen,status,key}

   if(seen.has(key)){reject(info,'Duplicate');if(kind==='refund'||kind==='cancelled'){const index=rows.findIndex(r=>r.key===key);rows[index]=row}continue}
   seen.add(key);rows.push(row)
  }
  if(!relevant)ignored++
  if((relevant||/orderhistory|注文履歴/i.test(name))&&Object.keys(info.reasons).length)diagnostics.push(info)
 }
 return {rows,skipped,ignored,diagnostics,sources}
}
