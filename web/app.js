const $ = id => document.getElementById(id)
const movie = $('movie')
const seek = $('seek')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const time = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
const media = (clip, ext) => './media/' + clip.id + '.' + ext
let clips = [], index = -1, playing = true, muted = true, noticeTimer

function notice(message) {
  clearTimeout(noticeTimer)
  $('notice').textContent = message
  $('notice').classList.add('show')
  noticeTimer = setTimeout(() => $('notice').classList.remove('show'), 2800)
}

function label(button, title, icon) {
  button.title = title
  button.setAttribute('aria-label', title)
  if (icon) button.querySelector('use').setAttribute('href', '#' + icon)
}

function controls() {
  const paused = movie.paused
  const action = paused ? 'Воспроизвести' : 'Пауза'
  $('card').classList.toggle('paused', paused)
  label($('surface'), action)
  label($('pauseBtn'), action, paused ? 'play' : 'pause')
  label($('audioBtn'), muted ? 'Включить звук' : 'Выключить звук', muted ? 'mute' : 'sound')
}

function progress() {
  const duration = movie.duration || clips[index]?.duration || 8
  const t = movie.currentTime || 0
  seek.max = duration
  seek.value = t
  seek.style.setProperty('--pct', Math.min(t / duration * 100, 100) + '%')
  $('timer').textContent = time(t) + ' / ' + time(Math.round(duration))
}

async function play() {
  if (!movie.hasAttribute('src') || !playing || document.hidden) {
    movie.pause()
    controls()
    return
  }
  movie.muted = muted
  try {
    await movie.play()
  } catch (error) {
    if (error.name === 'AbortError') return
    if (!muted && error.name === 'NotAllowedError') {
      muted = true
      return play()
    }
    playing = false
  }
  controls()
}

// Safari can require byte ranges even when the host returns the complete MP4.
const webkit = /AppleWebKit/i.test(navigator.userAgent) &&
  (!/Chrome|Chromium|Edg\//.test(navigator.userAgent) ||
   navigator.maxTouchPoints > 1 && /Macintosh|iPhone|iPad|iPod/.test(navigator.userAgent))
let objectURL, pending
async function showVideo(clip) {
  pending?.abort()
  movie.pause()
  movie.poster = media(clip, 'jpg')
  playing = true
  let src = media(clip, 'mp4')
  if (webkit) {
    movie.removeAttribute('src')
    movie.load()
    if (objectURL) URL.revokeObjectURL(objectURL)
    const {signal} = pending = new AbortController()
    try {
      const res = await fetch(src, {signal})
      if (res.ok) {
        const file = await res.blob()
        if (signal.aborted) return
        objectURL = URL.createObjectURL(file)
        src = objectURL
      }
    } catch {
      // The native player can still try the original URL.
    }
    if (signal.aborted) return
  }
  movie.src = src
  movie.load()
  play()
  progress()
}

function go(n) {
  if (!clips[n]) return
  const previous = index
  index = n
  const clip = clips[n]
  $('title').textContent = clip.title
  movie.setAttribute('aria-label', clip.title)
  $('number').textContent = (n + 1) + ' / ' + clips.length
  $('prev').disabled = n === 0
  $('next').disabled = n === clips.length - 1
  $('notice').classList.remove('show')
  showVideo(clip)
  if (previous >= 0 && n !== previous && !reduced.matches) {
    $('card').animate([
      {opacity: .55, transform: 'translateY(' + Math.sign(n - previous) * 48 + 'px)'},
      {opacity: 1, transform: 'none'}
    ], {duration: 250, easing: 'ease-out'})
  }
  const url = new URL(location.href)
  url.searchParams.set('v', clip.id)
  history.replaceState(null, '', url)
}

function toggle() {
  if (!clips[index]) return
  if (movie.error) return showVideo(clips[index])
  playing = !playing
  play()
}
function toggleAudio() {
  muted = !muted
  movie.muted = muted
  controls()
}
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if ($('view').requestFullscreen) await $('view').requestFullscreen()
    else if (movie.webkitEnterFullscreen) movie.webkitEnterFullscreen()
    else notice('Полный экран недоступен в этом браузере')
  } catch {
    notice('Не удалось открыть видео во весь экран')
  }
}

let startPoint = null, skipTap = 0
document.addEventListener('click', event => {
  const button = event.target.closest('[data-cmd]')
  if (!button) return
  if (event.detail && performance.now() < skipTap) return
  switch (button.dataset.cmd) {
    case 'prev': return go(index - 1)
    case 'next': return go(index + 1)
    case 'home': return go(0)
    case 'toggle': return toggle()
    case 'audio': return toggleAudio()
    case 'full': return fullscreen()
    case 'retry': return start()
  }
})
const feed = $('feed')
feed.addEventListener('touchstart', e => {
  startPoint = e.touches.length === 1 && !e.target.closest('input') ? e.touches[0] : null
}, {passive: true})
feed.addEventListener('touchcancel', () => { startPoint = null })
feed.addEventListener('touchend', e => {
  if (!startPoint) return
  const dx = startPoint.clientX - e.changedTouches[0].clientX
  const dy = startPoint.clientY - e.changedTouches[0].clientY
  startPoint = null
  if (Math.abs(dy) > 32 && Math.abs(dy) > Math.abs(dx) * 1.05) {
    skipTap = performance.now() + 350
    go(index + Math.sign(dy))
  }
}, {passive: true})

let acc = 0, scrollTime = 0, last = -1000
window.addEventListener('wheel', e => {
  if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
  e.preventDefault()
  const now = performance.now(), gap = now - scrollTime
  scrollTime = now
  if (gap > 135) acc = 0
  if (now - last < 330 || gap < 115 && now - last < 850) return
  acc += e.deltaMode ? Math.sign(e.deltaY) * 32 : e.deltaY
  if (Math.abs(acc) >= 22) {
    go(index + Math.sign(acc))
    last = now
    acc = 0
  }
}, {passive: false})
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || index < 0) return
  if (e.target === seek && ['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return
  switch (e.key) {
    case 'ArrowUp': case 'PageUp': go(index - 1); break
    case 'ArrowDown': case 'PageDown': go(index + 1); break
    case 'Home': go(0); break
    case 'End': go(clips.length - 1); break
    case ' ': if (e.target.closest('button')) return; toggle(); break
    case 'm': case 'ь': toggleAudio(); break
    default: return
  }
  e.preventDefault()
})
seek.oninput = () => {
  if (movie.readyState) movie.currentTime = Number(seek.value)
  progress()
}
movie.onplay = movie.onpause = controls
movie.ontimeupdate = movie.onloadedmetadata = progress
movie.onerror = () => {
  playing = false
  controls()
  notice('Не удалось загрузить ролик. Нажми на видео для повтора.')
}
document.addEventListener('visibilitychange', play)
async function start() {
  $('loading').textContent = 'Загрузка…'
  try {
    const res = await fetch('./clips.json')
    if (!res.ok) throw new Error()
    const catalog = await res.json()
    if (!Array.isArray(catalog) || !catalog.length) throw new Error()
    clips = catalog
    const id = new URL(location.href).searchParams.get('v')
    go(Math.max(0, clips.findIndex(c => c.id === id)))
    $('loading').hidden = true
  } catch {
    $('loading').innerHTML = 'Не удалось открыть ленту. <button data-cmd="retry">Повторить</button>'
  }
}
start()
