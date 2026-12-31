const page=/*PAGE*/null
const clips=/*CLIPS*/[]
const ids=new Set(clips.map(c=>c.id))
const cookie='__Host-mechanik'
const ttl=365*24*60*60
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'}
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}})
const err=(msg,status=400)=>json({error:msg},status)
const pagesOrigin='https://vladssl.github.io'
const pagesRequest=r=>r.headers.get('origin')===pagesOrigin
// Pages is a separate origin. Never use a Sites cookie or an author session there.
const getKey=r=>pagesRequest(r)
 ?r.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{32})$/)?.[1]
 :r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mechanik=([a-f0-9]{32})(?:;|$)/)?.[1]
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const digest=async str=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))))
function setKey(key){return {'Set-Cookie':cookie+'='+key+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(key?ttl:0)}}
function session(req,user,key){
 if(pagesRequest(req))return json(key?{...user,code:key}:user)
 return json(user,200,setKey(key))
}
async function member(r,db){
 const key=getKey(r)
 if(!key)return null
 return db.prepare('SELECT id,name FROM people WHERE secret=?').bind(await digest(key)).first()
}
function editor(r,env){
 if(pagesRequest(r))return false
 const mail=r.headers.get('oai-authenticated-user-email')
 return !!env.EDITOR_EMAIL && !!r.headers.get('oai-authenticated-user-id') && mail?.toLowerCase()===env.EDITOR_EMAIL.toLowerCase()
}
async function snapshot(req,env){
 const db=env.DB
 const me=await member(req,db)
 const [users,votes,more]=await db.batch([
  db.prepare('SELECT id,name FROM people WHERE EXISTS (SELECT 1 FROM likes WHERE person=people.id) ORDER BY created'),
  db.prepare('SELECT person,clip FROM likes ORDER BY created DESC'),
  db.prepare('SELECT id,title,text,duration FROM uploads ORDER BY created DESC')
 ])
 return json({me:me||{id:null,name:null},editor:!!editor(req,env),people:users.results,likes:votes.results,clips:[...more.results,...clips]})
}
function properWrite(req){
 if(pagesRequest(req))return true
 const url=new URL(req.url),origin=req.headers.get('origin')
 return origin===url.origin && !['cross-site','same-site'].includes(req.headers.get('sec-fetch-site'))
}
async function serveApi(req,env,path){
 const origin=req.headers.get('origin')
 if(!pagesRequest(req)){
  if(origin&&origin!==new URL(req.url).origin)return err('Недоступный источник запроса',403)
  return votes(req,env,path)
 }
 if(!/^\/api\/(?:state|profile|restore|logout|code|like\/[a-z0-9-]{1,60})$/.test(path))return err('Доступ запрещён',403)
 const response=req.method==='OPTIONS'
  ?new Response(null,{status:204,headers:{
    'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers':'Authorization, Content-Type',
    'Access-Control-Max-Age':'600'
  }})
  :await votes(req,env,path)
 response.headers.set('Access-Control-Allow-Origin',pagesOrigin)
 response.headers.set('Vary','Origin')
 return response
}
async function votes(req,env,path){
 const db=env.DB
 if(req.method==='GET' && path==='/api/state')return snapshot(req,env)
 if(req.method==='GET' && path==='/api/code'){
  if(!await member(req,db))return err('Сначала укажи имя',401)
  return json({code:getKey(req)})
 }
 if(!properWrite(req))return err('Открой ленту в отдельной вкладке',403)
 if(path==='/api/upload' && req.method==='POST')return upload(req,env)
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json'||Number(req.headers.get('content-length'))>4096)return err('Ожидался JSON')
 const body=await req.json().catch(()=>null)
 if(!body || typeof body!=='object')return err('Не удалось прочитать запрос')
 if(req.method==='POST'){
  if(path==='/api/logout')return session(req,{ok:true},'')
  if(path==='/api/restore'){
   const key=String(body.code||'').toLowerCase().replace(/[\s-]/g,'')
   if(!/^[a-f0-9]{32}$/.test(key))return err('Проверь код профиля')
   const user=await db.prepare('SELECT id,name FROM people WHERE secret=?').bind(await digest(key)).first()
   if(!user)return err('Профиль не найден',404)
   return session(req,user,key)
  }
  if(path==='/api/profile'){
   const name=typeof body.name==='string'?body.name.normalize('NFKC').trim().replace(/\s+/g,' '):''
   if(!/^[\p{L}\d][\p{L}\p{M}\d ._’'-]{0,29}$/u.test(name))return err('Используй буквы и цифры, до 30 символов')
   const older=await member(req,db), norm=name.toLowerCase(),id=older?.id||crypto.randomUUID(),key=older?getKey(req):hex(crypto.getRandomValues(new Uint8Array(16)))
   const query=older
    ?db.prepare('UPDATE OR IGNORE people SET name=?,normalized=? WHERE id=?').bind(name,norm,id)
    :db.prepare('INSERT OR IGNORE INTO people(id,name,normalized,secret,created) VALUES(?,?,?,?,?)').bind(id,name,norm,await digest(key),Date.now())
   if(!(await query.run()).meta.changes)return err('Это имя уже занято. Добавь фамилию или войди по коду.',409)
   return session(req,{id,name},key)
  }
 }
 if(path.startsWith('/api/like/') && req.method==='PUT'){
  const id=path.slice(10)
  if(typeof body.liked!=='boolean'||!/^[-a-z0-9]{1,60}$/.test(id))return err('Проверь ролик и действие')
  if(!ids.has(id)&&!await db.prepare('SELECT id FROM uploads WHERE id=?').bind(id).first())return err('Ролик не найден',404)
  const user=await member(req,db)
  if(!user)return err('Сначала укажи имя',401)
  if(body.liked)await db.prepare('INSERT OR IGNORE INTO likes(person,clip,created) VALUES(?,?,?)').bind(user.id,id,Date.now()).run()
  else await db.prepare('DELETE FROM likes WHERE person=? AND clip=?').bind(user.id,id).run()
  return json({liked:body.liked})
 }
 return err('Страница не найдена',404)
}
async function upload(req,env){
 if(!editor(req,env))return err('Только для владельца',403)
 if(Number(req.headers.get('content-length'))>22000000)return err('Максимальный размер видео 20 МБ',413)
 const form=await req.formData()
 const file=form.get('file'),img=form.get('cover'),duration=Number(form.get('duration')),title=String(form.get('title')||'').trim(),text=String(form.get('text')||'').trim()
 if(!title||title.length>80||text.length>3000||!(duration>0&&duration<=180)||file?.type!=='video/mp4'||!file.size||file.size>20000000||!img?.size||img.size>1500000||img.type!=='image/jpeg')return err('Нужен MP4 до 20 МБ и 3 минут, название и обложка')
 if(new TextDecoder().decode(await file.slice(4,8).arrayBuffer())!=='ftyp')return err('Выбери видео MP4')
 const id='new-'+crypto.randomUUID()
 await env.BUCKET.put(id+'.mp4',file.stream(),{httpMetadata:{contentType:'video/mp4'}})
 await env.BUCKET.put(id+'.jpg',img.stream(),{httpMetadata:{contentType:'image/jpeg'}})
 await env.DB.prepare('INSERT INTO uploads(id,title,text,duration,created) VALUES(?,?,?,?,?)').bind(id,title,text,duration,Date.now()).run()
 return json({id})
}
async function media(req,env,path){
 const file=path.slice(7)
 if(!/^[a-z0-9-]+\.(mp4|webp|jpg)$/.test(file))return new Response(null,{status:404})
 if(file.startsWith('new-')||!env.ASSETS){
  const obj=await env.BUCKET?.get(file,{range:req.headers})
  if(obj){
   const h=new Headers({'Cache-Control':'public, max-age=86400','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'})
   obj.writeHttpMetadata(h)
   const range=obj.range
   if(range && range.length!==undefined)h.set('Content-Range','bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+obj.size)
   h.set('Content-Length',String(range?.length??obj.size))
   return new Response(req.method==='HEAD'?null:obj.body,{headers:h,status:h.has('Content-Range')?206:200})
  }
 }
 if(env.ASSETS)return env.ASSETS.fetch(req)
 return new Response(null,{status:404})
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 try{
  if(path==='/'||path==='/index.html')return new Response(page,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'"}})
  if(path==='/robots.txt')return new Response('User-agent: *\nDisallow: /\n')
  if(path.startsWith('/api/'))return await serveApi(req,env,path)
  if(path.startsWith('/media/')&&['GET','HEAD'].includes(req.method))return await media(req,env,path)
  return new Response(null,{status:404})
 }catch(e){console.error('Feed error',path,e.name,e.message?.slice(0,120));return err('Сервер временно недоступен. Попробуй ещё раз.',503)}
}}
