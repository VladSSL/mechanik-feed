import {readFile,writeFile,mkdir,cp,rm,stat} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const text=f=>readFile(f,'utf8')
const clips=JSON.parse(await text('clips.json'))
assert(new Set(clips.map(c=>c.id)).size===clips.length)
for(const clip of clips){
  assert(/^[a-z0-9-]+$/.test(clip.id) && clip.title && clip.duration>0)
  for(const ext of ['mp4','webp','jpg'])assert((await stat('media/'+clip.id+'.'+ext)).size>500)
}
const css=await text("web/style.css"),js=await text("web/app.js")
const mark=await text("web/mark.svg")
const page=(await text('web/index.html')).replace('<!--MARK-->',()=>mark).replace('<!--STYLE-->',()=>'<style>'+css+'</style>').replace('<!--JS-->',()=>'<script type="module">'+js+'</script>')
const worker=(await text('worker/index.js')).replace('/*PAGE*/null',()=>JSON.stringify(page)).replace('/*CLIPS*/[]',()=>JSON.stringify(clips))
await rm('dist',{force:true,recursive:true})
for(const d of ['dist/server','dist/.openai','dist/client'])await mkdir(d,{recursive:true})
await writeFile('dist/server/index.js',worker)
await cp('.openai/hosting.json','dist/.openai/hosting.json')
await cp('drizzle','dist/drizzle',{recursive:true})
await cp('media','dist/client/media',{recursive:true})
assert.equal(typeof (await import('../dist/server/index.js')).default.fetch,'function')
console.log(clips.length+' роликов. Сборка готова.')
