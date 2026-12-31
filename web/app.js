const $=id=>document.getElementById(id)
// Only the exported Pages document has this marker. Sites uses its own HttpOnly cookie.
const pages=document.querySelector('meta[name="mechanik-pages"]')!==null
const backend=pages?'https://mechanik-feed.mechanic-tea-7150.chatgpt.site':''
const profileStore='mechanik-feed.viewer.v1'
let viewerKey='',offline=false
if(pages)try{viewerKey=localStorage.getItem(profileStore)||''}catch{}
function remember(key){
 viewerKey=key
 try{if(key)localStorage.setItem(profileStore,key);else localStorage.removeItem(profileStore)}catch{}
}
const movie=$('movie'),seek=$('seek'),modal=$('modal'),content=$('content')
const icon=s=>'<svg aria-hidden="true"><use href="#'+s+'"/></svg>'
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const label=(e,txt)=>{e.setAttribute('aria-label',txt);e.title=txt}
const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const contacts='🌐 механик.мрнк.рф\n☎️ 8 800 600-88-89 (бесплатно по РФ)\n📞 +7 (343) 345-58-88\n📱 MAX / Telegram / WhatsApp: +7 961 770-80-80'
let db={me:{},likes:[],people:[],clips:[]}, index=0, desired=true, current=null, mode='', waiting=false, lastTap=0, timer, tap, pendingLike=false, muted=true, generation=0, loading=false
const byId=id=>db.clips.find(c=>c.id===id)
const votes=id=>db.likes.filter(l=>l.clip===id)
const voted=id=>votes(id).some(l=>l.person===db.me.id)
const urlFor=c=>new URL('./?v='+encodeURIComponent(c.id),location.href).href
const media=(c,ext='mp4')=>(c.id.startsWith('new-')?backend+'/media/':'./media/')+c.id+'.'+(ext==='webp'&&c.id.startsWith('new-')?'jpg':ext)
const personVotes=id=>db.likes.filter(l=>l.person===id)
const avatar=name=>'<span class="avatar">'+esc(name[0].toUpperCase())+'</span>'
const amt=n=>'<span class="amount">'+icon('heart')+n+'</span>'
const button=(cmd,txt,cls='ghost')=>'<button type="button" class="'+cls+'" data-cmd="'+cmd+'">'+txt+'</button>'
function alertUser(msg){
 clearTimeout(timer)
 if(modal.open){let e=$('feedback');if(!e){e=document.createElement('div');e.className='err';e.id='feedback';content.append(e)}e.textContent=msg;e.scrollIntoView({block:'nearest'});return}
 $('notice').textContent=msg;$('notice').classList.add('show')
 timer=setTimeout(()=>$('notice').classList.remove('show'),2600)
}
async function api(path,body,method=body?'POST':'GET'){
 const form=body instanceof FormData
 const headers=!body||form?{}:{'Content-Type':'application/json'}
 if(pages&&viewerKey)headers.Authorization='Bearer '+viewerKey
 const res=await fetch(backend+'/api/'+path,{method,body:form?body:JSON.stringify(body),headers,
  credentials:pages?'omit':'same-origin',cache:'no-store',redirect:'error',
  signal:path==='state'&&AbortSignal.timeout?AbortSignal.timeout(10000):undefined})
 const result=await res.json().catch(()=>null)
 if(!res.ok||!result)throw new Error(result?.error||'Нет связи с сервером')
 if(pages&&(path==='profile'||path==='restore'))remember(result.code)
 if(pages&&path==='logout')remember('')
 return result
}
function controls(){
 const paused=movie.paused
 $('card').classList.toggle('paused',paused)
 $('pauseBtn').innerHTML=icon(paused?'play':'pause')
 $('audioBtn').innerHTML=icon(muted?'mute':'sound')
 label($('surface'),paused?'Воспроизвести':'Пауза')
 label($('pauseBtn'),paused?'Воспроизвести':'Пауза')
 label($('audioBtn'),muted?'Включить звук':'Выключить звук')
}
function numbers(){
 if(!current)return
 $('number').textContent=(index+1)+' / '+db.clips.length
 $('like').setAttribute('aria-pressed',voted(current.id))
 label($('like'),voted(current.id)?'Снять лайк':'Нравится')
 $('count').textContent=offline?'—':votes(current.id).length
 $('prev').disabled=index<=0;$('next').disabled=index>=db.clips.length-1
 $('name').textContent=db.me.name||'Мой профиль'
 label(document.querySelector('.profile'),db.me.name||'Мой профиль')
}
function progress(){
 const duration=movie.duration||current?.duration||8
 const t=movie.currentTime||0
 seek.max=duration;seek.value=t
 seek.style.setProperty('--pct',Math.min(t/duration*100,100)+'%')
 $('timer').textContent=time(t)+' / '+time(Math.round(duration))
}
async function play(){
 if(!movie.hasAttribute('src')||!desired||modal.open||document.hidden){movie.pause();controls();return}
 movie.muted=muted
 try{await movie.play()}catch(e){
  if(e.name==='AbortError')return
  if(!muted&&e.name==='NotAllowedError'){muted=true;return play()}
  desired=false
 }
 controls()
}
// iOS Safari seeks via byte ranges. The static host can respond with a full 200
// instead of 206, so cache the short MP4 in a revocable local blob on WebKit.
const webkit=/AppleWebKit/i.test(navigator.userAgent)&&(!/Chrome|Chromium|Edg\//.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Macintosh|iPhone|iPad|iPod/.test(navigator.userAgent))
let objectURL,requestToken=0,abort
async function showVideo(clip){
 const seq=++requestToken
 abort?.abort()
 if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null}
 movie.pause();movie.poster=media(clip,'jpg')
 desired=true
 let src=media(clip)
 if(webkit&&!clip.id.startsWith('new-')){
  movie.removeAttribute('src');movie.load()
  abort=new AbortController()
  try{
   const res=await fetch(src,{signal:abort.signal})
   if(!res.ok)throw Error('Видео недоступно')
   const file=await res.blob()
   if(seq!==requestToken)return
   objectURL=URL.createObjectURL(file);src=objectURL
  }catch(e){if(seq!==requestToken)return}
 }
 movie.src=src;movie.load();play();progress()
}
function go(n,animate=true){
 if(!db.clips[n])return
 const delta=n-index
 index=n
 clearTimeout(tap);lastTap=0;current=db.clips[n]
 $('title').textContent=current.title
 movie.setAttribute('aria-label',current.title)
 showVideo(current);numbers()
 if(animate&&!reduced.matches&&delta)$('card').animate([{opacity:.55,transform:'translateY('+Math.sign(delta)*48+'px)'},{opacity:1,transform:'none'}],{duration:250,easing:'ease-out'})
 const u=new URL(location.href);u.searchParams.set('v',current.id);history.replaceState(null,'',u)
}
async function sync(start=false){
 const seq=++generation
 const state=await api('state')
 if(seq!==generation)return
 if(offline){offline=false;alertUser('Связь восстановлена')}
 const changed=JSON.stringify(state)!==JSON.stringify(db)
 db=state
 if(start||!current){
  const id=new URL(location.href).searchParams.get('v')
  go(Math.max(0,db.clips.findIndex(c=>c.id===id)),false)
  $('loading').hidden=true
 }else{
  index=db.clips.findIndex(c=>c.id===current.id)
  if(index<0)go(0)
  numbers()
  if(changed&&modal.open&&['stats','people','voters','all'].includes(mode)){
   const top=content.scrollTop;openPanel(mode);content.scrollTop=top
  }
 }
}
function popup(type,heading,html,wide=false){
 mode=type;clearTimeout(tap);movie.pause()
 modal.classList.toggle('wide',wide);$('heading').textContent=heading
 content.innerHTML=html;content.scrollTop=0
 if(!modal.open)modal.showModal()
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('current',b.dataset.cmd===(type==='all'?'all':type==='stats'||type==='people'?'stats':'')))
}
function close(){if(modal.open)modal.close();mode='';pendingLike=false;play()}
modal.addEventListener('close',()=>{
 if(modal.open)return
 pendingLike=false;mode=''
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('current',b.dataset.cmd==='feed'))
 play()
})
modal.onclick=e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()}}
function burst(){
 if(!reduced.matches)$('burst').animate([{opacity:0,scale:'.45'},{opacity:1,scale:'1.1',offset:.3},{opacity:1,scale:'.97',offset:.58},{opacity:0,scale:'1.13',translate:'0 -35px'}],{duration:540,easing:'ease-out'})
}
async function like(onlyAdd=false){
 if(!current||waiting)return
 if(offline)return reconnect()
 if(!db.me.id){pendingLike=true;return openPanel('profile')}
 const id=current.id,add=!voted(id)
 if(onlyAdd&&!add){burst();return}
 waiting=true
 ++generation
 const before=db.likes
 db.likes=add?[{person:db.me.id,clip:id},...before]:before.filter(l=>l.person!==db.me.id||l.clip!==id)
 numbers();if(add)burst()
 try{await api('like/'+id,{liked:add},'PUT')}
 catch(e){db.likes=before;numbers();alertUser(e.message)}
 finally{waiting=false;sync().catch(()=>{})}
}
const clipRow=c=>'<div class="line"><button class="select" data-cmd="go" data-id="'+c.id+'"><img src="'+media(c,'webp')+'" alt=""><span class="label">'+esc(c.title)+'</span></button><button data-cmd="voters" data-id="'+c.id+'" aria-label="Кто поставил лайк на '+esc(c.title)+'">'+amt(votes(c.id).length)+'</button></div>'
const viewerRow=p=>'<button class="line" data-cmd="personal" data-id="'+p.id+'">'+avatar(p.name)+'<span class="label">'+esc(p.name)+(p.id===db.me.id?' · вы':'')+'</span>'+amt(personVotes(p.id).length)+'</button>'
const tabs=type=>'<div class="tabs">'+button('stats','Ролики',type==='stats'?'on':'')+button('people','Участники',type==='people'?'on':'')+'</div>'
let selected
function openPanel(cmd,id){
 if(!current)return
 if(offline&&['profile','stats','voters','people','personal','all'].includes(cmd))return reconnect()
 if(cmd==='all'){
  return popup(cmd,'Все ролики','<div class="wall">'+db.clips.map(c=>'<button class="tile '+(current.id===c.id?'active':'')+'" data-cmd="go" data-id="'+c.id+'"><img src="'+media(c,'webp')+'" alt=""><span>'+esc(c.title)+amt(votes(c.id).length)+'</span></button>').join('')+'</div>',true)
 }
 if(cmd==='stats')return popup(cmd,'Рейтинг',tabs(cmd)+[...db.clips].sort((a,b)=>votes(b.id).length-votes(a.id).length).map(clipRow).join(''))
 if(cmd==='people')return popup(cmd,'Рейтинг',tabs(cmd)+'<p class="info">Сколько лайков поставил каждый участник</p>'+([...db.people].sort((a,b)=>personVotes(b.id).length-personVotes(a.id).length).map(viewerRow).join('')||'<p>Пока никто не поставил лайк.</p>'))
 if(cmd==='personal'){
  const p=db.people.find(x=>x.id===id)
  if(p)return popup(cmd,p.name,'<p class="info">Понравившиеся ролики</p>'+db.clips.filter(c=>votes(c.id).some(l=>l.person===id)).map(clipRow).join('')+button('people','Все участники','alt'))
 }
 if(cmd==='voters'){
  selected=id||(mode==='voters'&&selected)||current.id
  const c=byId(selected),ids=votes(selected).map(l=>l.person)
  return popup(cmd,'Кому понравилось','<p class="info">'+esc(c.title)+' · '+ids.length+'</p>'+(db.people.filter(p=>ids.includes(p.id)).map(p=>'<button class="line" data-cmd="personal" data-id="'+p.id+'">'+avatar(p.name)+'<span class="label">'+esc(p.name)+'</span></button>').join('')||'<p>Пока нет лайков</p>')+button('stats','Рейтинг роликов','alt'))
 }
 if(cmd==='post'){
  const c=current
  return popup(cmd,c.title,'<div id="postText" class="post">'+esc(c.text||'Без текста')+'</div><label class="check"><input id="contact" type="checkbox">Добавить контакты</label><div class="row">'+button('copy',icon('copy')+'Текст','action')+'<a href="'+media(c)+'" class="ghost" download>'+icon('save')+'Видео</a><a href="'+media(c,'webp')+'" class="ghost" download>'+icon('save')+'Обложка</a></div>')
 }
 if(cmd==='profile'||cmd==='restore'){
  const me=db.me,restore=cmd==='restore'
  const admin=db.editor?button('upload',icon('plus')+'Добавить ролик','ghost'):'<a class="alt" target="_top" href="'+backend+'/signin-with-chatgpt?return_to=/">Вход для автора</a>'
  popup(cmd,restore?'Войти по коду':me.id?'Мой профиль':pendingLike?'Кто ставит лайк?':'Мой профиль',
    '<form id="identity"><p class="info">'+(restore?'Код можно скопировать из своего профиля на другом устройстве.':'Имя и лайки увидят все, у кого есть ссылка. Можно использовать псевдоним.')+'</p>'+
    (restore?'<label for="alias">Код профиля</label><input type="password" required id="alias" autocomplete="off" maxlength="52">':'<label for="alias">Имя в ленте</label><input id="alias" value="'+esc(me.name||'')+'" maxlength="30" placeholder="Например, Саша" autocomplete="nickname" required>')+
    '<button class="action" type="submit">'+(pendingLike?'Войти и поставить лайк':restore?'Войти':me.id?'Сохранить имя':'Сохранить')+'</button></form>'+
    (restore?button('profile','Ввести имя','alt'):me.id?'<p class="info" style="margin-top:18px">Скопируй код, чтобы сохранить доступ к лайкам на другом устройстве. Никому его не передавай.</p><div class="row">'+button('code','Копировать код')+button('logout','Выйти')+'</div>':button('restore','У меня есть код профиля','alt'))+
    (!restore?'<div style="margin-top:18px">'+admin+'</div>':''))
  if(!me.id)$('alias').focus()
 }
 if(cmd==='upload'&&db.editor)popup(cmd,'Добавить ролик','<form id="publish"><p class="info">Ролик увидят все по ссылке. MP4 до 20 МБ и 3 минут.</p><label for="clipname">Название</label><input id="clipname" name="title" required maxlength="80"><label for="choose">Видео MP4</label><input id="choose" type="file" accept="video/mp4" name="file" required><label for="caption">Текст поста</label><textarea id="caption" name="text" maxlength="3000" rows="4"></textarea><button class="action">Опубликовать</button></form>')
}
async function copy(s,btn){
 try{await navigator.clipboard.writeText(s)}catch{
  const temp=document.createElement('textarea');temp.value=s;(modal.open?content:document.body).append(temp);temp.select()
  if(!document.execCommand('copy')){alertUser('Скопируй выделенный текст');return}
  temp.remove()
 }
 if(btn){const old=btn.innerHTML;btn.textContent='Скопировано';setTimeout(()=>btn.innerHTML=old,1500)}else alertUser('Ссылка скопирована')
}
async function upload(form){
 const fd=new FormData(form),file=fd.get('file')
 if(file.size>20000000||file.type!=='video/mp4')throw Error('Выбери MP4 до 20 МБ')
 const v=document.createElement('video');v.muted=true;v.playsInline=true
 const link=URL.createObjectURL(file)
 try{
  await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=()=>fail(Error('Не удалось прочитать видео'));v.src=link;v.load()})
  if(!Number.isFinite(v.duration)||v.duration<=0||v.duration>180)throw Error('Выбери ролик до 3 минут')
  fd.set('duration',v.duration)
  const cv=document.createElement('canvas');cv.width=600;cv.height=750
  const g=cv.getContext('2d'),s=Math.max(600/v.videoWidth,750/v.videoHeight)
  g.drawImage(v,(600-s*v.videoWidth)/2,(750-s*v.videoHeight)/2,s*v.videoWidth,s*v.videoHeight)
  fd.set('cover',await new Promise(ok=>cv.toBlob(ok,'image/jpeg',.88)),'cover.jpg')
  const saved=await api('upload',fd)
  await sync();close();go(db.clips.findIndex(c=>c.id===saved.id));alertUser('Ролик опубликован')
 }finally{URL.revokeObjectURL(link)}
}
document.addEventListener('submit',async e=>{
 e.preventDefault();const form=e.target,btn=form.querySelector('button');if(btn.disabled)return
 btn.disabled=true;const old=btn.innerText;btn.innerText='Сохраняем…';loading=true
 try{
  if(form.id==='publish')await upload(form)
  else{
   const value=$('alias').value.trim(),add=pendingLike
   if(mode==='restore')await api('restore',{code:value});else await api('profile',{name:value})
   await sync()
   if(!db.me.id)throw Error(pages?'Не удалось сохранить профиль. Попробуй ещё раз.':'Разреши cookie для сохранения профиля')
   close();if(add)await like(true)
  }
 }catch(err){alertUser(err.message)}finally{btn.disabled=false;btn.innerText=old;loading=false}
})
const toggle=()=>{if(movie.error&&current)return showVideo(current);desired=!desired;play()}
function toggleAudio(){muted=!muted;movie.muted=muted;controls();if(!movie.paused)play()}
let skipTap=0
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-cmd]');if(!b)return
 const {cmd,id}=b.dataset
 try{
  switch(cmd){
   case 'prev':return go(index-1)
   case 'next':return go(index+1)
   case 'home':return go(0,false)
   case 'feed':return go(index,false)
   case 'go':close();return go(db.clips.findIndex(c=>c.id===id))
   case 'close':return close()
   case 'like':return like()
   case 'toggle':
    if(b.id!=='surface'||e.detail===0)return toggle()
    if(performance.now()<skipTap)return
    clearTimeout(tap)
    if(lastTap&&performance.now()-lastTap<280){lastTap=0;return like(true)}
    lastTap=performance.now();tap=setTimeout(toggle,275);return
   case 'audio':return toggleAudio()
   case 'full':
    if(document.fullscreenElement)await document.exitFullscreen()
    else if($('view').requestFullscreen)await $('view').requestFullscreen()
    else if(movie.webkitEnterFullscreen)movie.webkitEnterFullscreen()
    else alertUser('Полный экран недоступен в этом браузере')
    return
   case 'share':
    if(navigator.share){try{await navigator.share({title:current.title,url:urlFor(current)});return}catch(err){if(err.name==='AbortError')return}}
    return await copy(urlFor(current))
   case 'code':return await copy((await api('code')).code,b)
   case 'logout':await api('logout',{});close();return await sync()
   case 'copy':return await copy($('postText').textContent,b)
   case 'retry':return start()
   default:return openPanel(cmd,id)
  }
 }catch(err){alertUser(err.message)}
})
document.onchange=e=>{if(e.target.id==='contact')$('postText').textContent=(current.text||'')+(e.target.checked?'\n\n'+contacts:'')}
let startPoint=null,acc=0,scrollTime=0,last=0
const feed=$('feed')
feed.addEventListener('touchstart',e=>{
 startPoint=e.touches.length===1&&!e.target.closest('input')?e.touches[0]:null
},{passive:true})
feed.addEventListener('touchcancel',()=>startPoint=null)
feed.addEventListener('touchend',e=>{
 if(!startPoint||modal.open)return
 const dx=startPoint.clientX-e.changedTouches[0].clientX,dy=startPoint.clientY-e.changedTouches[0].clientY
 startPoint=null
 if(Math.abs(dy)>32&&Math.abs(dy)>Math.abs(dx)*1.05){skipTap=performance.now()+350;go(index+Math.sign(dy))}
},{passive:true})
window.addEventListener('wheel',e=>{
 if(modal.open||e.ctrlKey||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return
 e.preventDefault();const now=performance.now(),gap=now-scrollTime;scrollTime=now
 if(gap>135)acc=0
 if(now-last<330||gap<115&&now-last<850)return
 acc+=e.deltaY*(e.deltaMode?22:1)
 if(Math.abs(acc)>=22){go(index+Math.sign(acc));last=now;acc=0}
},{passive:false})
document.addEventListener('keydown',e=>{
 if(modal.open||e.altKey||e.ctrlKey||e.metaKey||!current)return
 if(e.target===seek&&['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
 switch(e.key){
  case 'ArrowUp':case 'PageUp':go(index-1);break
  case 'ArrowDown':case 'PageDown':go(index+1);break
  case 'Home':go(0);break
  case 'End':go(db.clips.length-1);break
  case ' ':if(e.target.closest('button'))return;toggle();break
  case 'm':case 'ь':toggleAudio();break
  case 'l':case 'д':if(!e.repeat)like();break
  default:return
 }
 e.preventDefault()
})
seek.oninput=()=>{if(movie.readyState)movie.currentTime=Number(seek.value);progress()}
movie.onplay=movie.onpause=controls
movie.ontimeupdate=movie.onloadedmetadata=progress
movie.onerror=()=>{desired=false;controls();alertUser('Не удалось загрузить ролик. Нажми на видео для повтора.')}
document.addEventListener('visibilitychange',()=>{play();if(!document.hidden&&!loading&&!waiting)sync().catch(()=>{})})
setInterval(()=>{if(current&&!document.hidden&&!waiting&&!loading)sync().catch(()=>{})},12000)
async function reconnect(){
 try{await sync()}catch{alertUser('Лайки и рейтинг временно недоступны. Попробуй ещё раз.')}
}
async function start(){
 try{await sync(true);return}catch{}
 if(pages)try{
  db.clips=await (await fetch('./clips.json')).json()
  offline=true
  const id=new URL(location.href).searchParams.get('v')
  go(Math.max(0,db.clips.findIndex(c=>c.id===id)),false)
  $('loading').hidden=true
  alertUser('Ролики доступны. Восстанавливаем связь с рейтингом…')
  return
 }catch{}
 $('loading').innerHTML='Нет связи с сервером. '+button('retry','Повторить')
}
start()
