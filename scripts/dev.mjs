import {createServer} from 'node:http'
import {readFileSync,existsSync,readdirSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {extname} from 'node:path'
import './build.mjs'
const {default:worker}=await import('../dist/server/index.js')
mkdirSync('.cache',{recursive:true})
const init=!existsSync('.cache/local.sqlite')
const db=new DatabaseSync('.cache/local.sqlite')
if(init)for(const f of readdirSync('drizzle').filter(f=>f.endsWith(".sql")).sort())db.exec(readFileSync('drizzle/'+f,'utf8'))
function prepare(sql,values=[]){
 const stmt=db.prepare(sql)
 return {bind:(...v)=>prepare(sql,v),first:()=>stmt.get(...values),run:()=>({meta:stmt.run(...values)}),all:()=>({results:stmt.all(...values)})}
}
const env={DB:{prepare,batch:queries=>queries.map(q=>q.all())},ASSETS:{
 fetch(req){
  const file='dist/client'+new URL(req.url).pathname
  if(!existsSync(file))return new Response(null,{status:404})
  const data=readFileSync(file),range=req.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/)
  const h={'content-type':{'.mp4':'video/mp4','.webp':'image/webp','.jpg':'image/jpeg'}[extname(file)],'accept-ranges':'bytes'}
  if(range){
   const a=+range[1],b=range[2]?Math.min(+range[2],data.length-1):data.length-1
   h['content-range']='bytes '+a+'-'+b+'/'+data.length
   return new Response(data.subarray(a,b+1),{headers:h,status:206})
  }
  return new Response(data,{headers:h})
 }
}}
const server=createServer(async(req,res)=>{
 try{
  const headers=new Headers(req.headers)
  headers.delete('oai-authenticated-user-email');headers.delete('oai-authenticated-user-id')
  const body=[]
  for await(const chunk of req)body.push(chunk)
  const request=new Request('http://'+req.headers.host+req.url,{headers,method:req.method,body:body.length?Buffer.concat(body):undefined})
  const response=await worker.fetch(request,env)
  res.writeHead(response.status,Object.fromEntries(response.headers.entries()))
  res.end(Buffer.from(await response.arrayBuffer()))
 }catch(err){console.error(err);res.writeHead(500);res.end('Error')}
})
function flag(name){const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:null}
const port=Number(process.env.PORT||flag('--port')||5173)
server.listen(port,flag('--host')||'127.0.0.1',()=>console.log('Local: http://localhost:'+port+'/'))
