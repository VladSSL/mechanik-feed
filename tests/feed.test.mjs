import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = path => new URL('../' + path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8');
const html = read('index.html');
const css = read('web/style.css');
const js = read('web/app.js');

test('Главная страница подключает локальные файлы и содержит все элементы плеера', () => {
  assert.match(html, /<script\b[^>]*\bsrc=["'](?:\.\/)?web\/app\.js(?:\?[^"']+)?["']/i);
  assert.match(html, /<link\b[^>]*\bhref=["'](?:\.\/)?web\/style\.css(?:\?[^"']+)?["']/i);
  const ids = [...html.matchAll(/\sid=["']([^"']+)["']/g)].map(m => m[1]);
  for (const id of ['movie', 'seek', 'prev', 'next', 'audioBtn', 'pauseBtn', 'surface', 'timer', 'number']) {
    assert.equal(ids.filter(value => value === id).length, 1, '#' + id);
  }
});

test('У каждого ролика уникальный идентификатор и локальный MP4', () => {
  const clips = JSON.parse(read('clips.json'));
  assert.ok(Array.isArray(clips) && clips.length > 0);
  assert.equal(new Set(clips.map(c => c.id)).size, clips.length);
  for (const { id } of clips) {
    assert.match(id, /^[a-z0-9-]+$/);
    const video = readFileSync(file('media/' + id + '.mp4'));
    assert.equal(video.toString('ascii', 4, 8), 'ftyp', id);
  }
});

test('Дорожка и бегунок перемотки серые в WebKit и Firefox', () => {
  const styles = css.replace(/\s+/g, '');
  assert.match(styles, /--progress:#858585[;}]/i);
  assert.match(styles, /--track:#dedede[;}]/i);
  for (const [part, color] of [
    ['webkit-slider-runnable-track', 'track'], ['webkit-slider-runnable-track', 'progress'],
    ['webkit-slider-thumb', 'progress'], ['moz-range-thumb', 'progress'],
    ['moz-range-track', 'track'], ['moz-range-progress', 'progress'],
  ]) {
    const rule = styles.match(new RegExp('#seek::-' + part + '[^{]*\\{([^}]*)\\}'))?.[1];
    assert.ok(rule?.includes('var(--' + color + ')'), part + ' → --' + color);
  }
});

test('Лента работает без серверного API, внешних ресурсов и социальных кнопок', () => {
  for (const [name, text] of Object.entries({ html, js, css })) {
    const source = text.replaceAll('http://www.w3.org/2000/svg', '');
    assert.doesNotMatch(source, /(?:https?|wss?):\/\/|["'(\s]\/\/[\w.-]+\.[a-z]|\/api\/|chatgpt\.site/i, name);
    assert.doesNotMatch(source, /(?:id|data-cmd)=["'](?:heart|like|voters|profile|ranking|share|comments?|upload)["']|лайк|нравится|рейтинг|мой профиль|поделиться/i, name);
  }
});
