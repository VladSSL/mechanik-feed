import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const read=file=>readFile(file,'utf8')
const version=async file=>createHash('sha256').update(await read(file)).digest('hex').slice(0,12)
const api='https://mechanik-feed.mechanic-tea-7150.chatgpt.site'
const page=(await read('web/index.html'))
 .replace('<!--MARK-->',await read('web/mark.svg'))
 .replace('<!--STYLE-->',`<meta name="mechanik-pages" content="1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' ${api}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${api}; media-src 'self' blob: ${api}; object-src 'none'; base-uri 'none'; form-action 'self'">
<link rel="stylesheet" href="./web/style.css?v=${await version('web/style.css')}">`)
 .replace('<!--JS-->',`<script type="module" src="./web/app.js?v=${await version('web/app.js')}"></script>`)
 .replace('poster="/media/','poster="./media/')
assert(!page.includes('<!--')&&!/(?:href|src|poster)="\//.test(page))
if(process.argv.includes('--check')){
 assert.equal(await read('index.html'),page,'Run npm run pages to update index.html')
 await read('.nojekyll')
}else{
 await writeFile('index.html',page)
 await writeFile('.nojekyll','')
}
