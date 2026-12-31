// From the project root after building the worker: node --test tests/worker-tests.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const { default: worker } = await import(pathToFileURL(resolve('dist/server/index.js')).href);
const migrations = readdirSync('drizzle').filter(name => name.endsWith('.sql')).sort()
  .map(name => readFileSync(resolve('drizzle', name), 'utf8'));
assert.ok(migrations.length, 'No SQL migrations found in drizzle/');
const origin = 'https://example.org';
const otherOrigin = 'https://example.org.invalid';
const clip = '01-citrus';

// D1 statements have immutable bindings. A batch runs synchronously as a single
// transaction so another request cannot observe part of its changes.
function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON');
  for (const sql of migrations) db.exec(sql);

  function prepare(sql, values = []) {
    const statement = db.prepare(sql);
    function execute() {
      if (statement.columns().length) {
        const results = statement.all(...values).map(row => ({ ...row }));
        return { results, success: true, meta: { changes: 0 } };
      }
      const { changes, lastInsertRowid } = statement.run(...values);
      return { results: [], success: true, meta: { changes, last_row_id: lastInsertRowid } };
    }
    return {
      bind: (...args) => prepare(sql, args),
      async first(column) {
        const row = statement.get(...values);
        if (!row) return null;
        return column === undefined ? { ...row } : row[column];
      },
      async all() { return execute(); },
      async run() { return execute(); },
      async raw() {
        statement.setReturnArrays(true);
        try { return statement.all(...values); }
        finally { statement.setReturnArrays(false); }
      },
      execute,
    };
  }
  return {
    prepare,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const result = statements.map(statement => statement.execute());
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

// Each viewer has an independent cookie jar, but all viewers in a test share DB.
function viewer(DB) {
  const cookies = new Map();
  async function request(method, path, json, from = origin) {
    const headers = new Headers();
    if (cookies.size) headers.set('Cookie', [...cookies.values()].join('; '));
    if (method !== 'GET') {
      headers.set('Origin', from);
      headers.set('Content-Type', 'application/json');
    }
    const req = new Request(new URL(path, origin), { method, headers, body: JSON.stringify(json) });
    const res = await worker.fetch(req, { DB }, {});
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      cookies.set(pair.split('=')[0], pair);
    }
    return res;
  }

  const profile = (name, from) => request('POST', '/api/profile', { name }, from);
  const like = (liked, id = clip, from) => request('PUT', '/api/like/' + id, { liked }, from);
  async function state() {
    const res = await request('GET', '/api/state');
    assert.equal(res.status, 200, 'GET /api/state');
    return res.json();
  }
  async function register(name) {
    const res = await profile(name);
    assert.equal(res.status, 200, 'POST /api/profile');
    assert.ok(res.headers.getSetCookie().some(cookie => /;\s*HttpOnly(?:;|$)/i.test(cookie)),
      'The session cookie must be HttpOnly');
    const { me } = await state();
    assert.equal(me.name, name);
    assert.ok(typeof me.id === 'string' && me.id.length > 0);
    return me.id;
  }
  return { state, profile, like, register };
}

function reject(res) {
  assert.ok(res.status >= 400 && res.status < 500, 'Expected client error, got ' + res.status);
}

function voters(state) {
  return state.likes.filter(vote => vote.clip === clip).map(vote => vote.person).sort();
}

test('Гость видит каталог с уникальными ID, но не получает чужой профиль', async t => {
  const { me, people, clips, likes } = await viewer(database(t)).state();
  assert.equal(me.name, null);
  assert.ok(me.id === null || typeof me.id === 'string');
  assert.ok(Array.isArray(people) && Array.isArray(likes));
  assert.ok(clips.some(item => item.id === clip));
  assert.equal(new Set(clips.map(item => item.id)).size, clips.length);
  for (const item of clips) {
    for (const key of ['id', 'title', 'text']) assert.equal(typeof item[key], 'string', key);
    assert.ok(Number.isFinite(item.duration) && item.duration > 0, item.id);
  }
});

test('Чужой браузер не может занять то же имя, в том числе в другом регистре', async t => {
  const db = database(t);
  const a = viewer(db);
  const b = viewer(db);
  const id = await a.register('Виктор');
  for (const name of ['Виктор', 'вИКТОР']) {
    assert.equal((await b.profile(name)).status, 409);
    assert.equal((await b.state()).me.name, null);
  }
  assert.equal((await a.state()).me.id, id);
  assert.notEqual(await b.register('Антон'), id);
});

test('Два зрителя видят голоса друг друга, повторный PUT не удваивает и не возвращает лайк', async t => {
  const db = database(t);
  const a = viewer(db);
  const b = viewer(db);
  const first = await a.register('Павел');
  const second = await b.register('Елена');
  assert.notEqual(first, second);
  for (const response of await Promise.all([a.like(true), a.like(true)])) {
    assert.ok(response.ok, 'PUT like: ' + response.status);
  }
  assert.deepEqual(voters(await b.state()), [first]);
  assert.ok((await b.like(true)).ok);
  for (const [client, id] of [[a, first], [b, second]]) {
    const state = await client.state();
    assert.equal(state.me.id, id);
    assert.deepEqual(voters(state), [first, second].sort());
    assert.equal(new Set(state.people.map(p => p.id)).size, state.people.length);
    assert.equal(state.people.find(p => p.id === first)?.name, 'Павел');
    assert.equal(state.people.find(p => p.id === second)?.name, 'Елена');
  }
  assert.ok((await a.like(false)).ok);
  assert.ok((await a.like(false)).ok);
  assert.deepEqual(voters(await a.state()), [second]);
  assert.deepEqual(voters(await b.state()), [second]);
  assert.ok((await b.like(false)).ok);
  assert.deepEqual(voters(await a.state()), []);
});

test('Пустое имя и строка из пробелов не создают профиль', async t => {
  const client = viewer(database(t));
  for (const name of ['', '  \t  ']) {
    reject(await client.profile(name));
    assert.equal((await client.state()).me.name, null);
  }
});

test('Запись с чужим Origin запрещена для профиля и лайков', async t => {
  const client = viewer(database(t));
  reject(await client.profile('Михаил', otherOrigin));
  assert.equal((await client.state()).me.name, null);
  const id = await client.register('Михаил');
  reject(await client.like(true, clip, otherOrigin));
  assert.deepEqual(voters(await client.state()), []);
  assert.ok((await client.like(true)).ok);
  reject(await client.like(false, clip, otherOrigin));
  assert.deepEqual(voters(await client.state()), [id]);
});

test('Несуществующий ID не создаёт запись и не меняет настоящий голос', async t => {
  const client = viewer(database(t));
  const id = await client.register('Светлана');
  assert.ok((await client.like(true)).ok);
  const before = await client.state();
  assert.deepEqual(voters(before), [id]);
  for (const bad of ['99-unknown', 'invalid!']) {
    assert.ok(!before.clips.some(c => c.id === bad));
    reject(await client.like(true, bad));
    assert.deepEqual((await client.state()).likes, before.likes);
  }
});

test('Загрузка доступна только автору, новый ролик сразу попадает в ленту', async t => {
  const DB=database(t), blobs=new Map(), email='owner@example.org'
  const BUCKET={async put(key,body){blobs.set(key,await new Response(body).arrayBuffer())}}
  async function post(identity){
    const data=new FormData()
    data.set('file',new Blob([readFileSync('media/01-citrus.mp4')],{type:'video/mp4'}),'video.mp4')
    data.set('cover',new Blob([readFileSync('media/01-citrus.jpg')],{type:'image/jpeg'}),'cover.jpg')
    data.set('duration','8');data.set('title','Новый ролик')
    const headers={origin}
    if(identity){headers['oai-authenticated-user-id']='author';headers['oai-authenticated-user-email']=identity}
    return worker.fetch(new Request(origin+'/api/upload',{method:'POST',headers,body:data}),{DB,BUCKET,EDITOR_EMAIL:email})
  }
  assert.equal((await post()).status,403)
  assert.equal((await post('viewer@example.org')).status,403)
  assert.equal(blobs.size,0)
  const r=await post(email)
  assert.equal(r.status,200)
  assert.equal(blobs.size,2)
  const {id}=await r.json()
  const guest=viewer(DB)
  assert.equal((await guest.state()).clips[0].id,id)
  await guest.register('Николай')
  assert.equal((await guest.like(true,id)).status,200)
  assert.equal((await guest.state()).likes[0].clip,id)
})
test('Код восстанавливает профиль и лайки, коды других людей не видны', async t=>{
  const DB=database(t)
  const req=async(path,body,cookie='')=>worker.fetch(new Request(origin+'/api/'+path,{headers:{origin,cookie,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)}),{DB})
  const first=await req('profile',{name:'Иван'})
  const cookie=first.headers.get('set-cookie').split(';')[0]
  const {code}=await (await req('code',undefined,cookie)).json()
  assert.ok(code && code.length===32)
  assert.equal((await req('code')).status,401)
  assert.equal((await req('restore',{code:'0000'})).status,400)
  const back=await req('restore',{code})
  assert.equal((await back.json()).name,'Иван')
  assert.equal(back.headers.get('set-cookie').split(';')[0],cookie)
  assert.equal((await (await req('state')).text()).includes(code),false)
})
