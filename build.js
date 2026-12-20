import {stripTypeScriptTypes} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const read=f=>readFileSync(f,'utf8')
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js','const instructions='+JSON.stringify(read('skills/amazon-analytics/SKILL.md'))+',html='+JSON.stringify(read('page.html'))+',client='+JSON.stringify(read('importer.js')+'\n'+read('client.js'))+';\n'+stripTypeScriptTypes(read('sql.ts')+'\n'+read('database.ts')+'\n'+read('worker.ts')))
