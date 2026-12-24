const byId = id => document.getElementById(id)
const action = window.lan.action
const player = byId('name')
const race = byId('race')
const rules = byId('rules')
const races = { r: 'Random', p: 'Protoss', t: 'Terran', z: 'Zerg' }
player.value = localStorage.getItem('player') || 'Scout' + Math.floor(1000 + Math.random() * 9000)
race.value = localStorage.getItem('race') || 'r'
rules.value = localStorage.getItem('rules') || 'casual'

function enter(mode, id) {
  localStorage.setItem('player', player.value.trim())
  localStorage.setItem('rules', rules.value)
  localStorage.setItem('race', race.value)
  action(mode, {
    id,
    name: player.value.trim(),
    race: race.value,
    classic: rules.value === 'classic',
  })
}
function el(tag, text) {
  const item = document.createElement(tag)
  item.textContent = text
  return item
}
byId('host').onclick = () => enter('host')
byId('leave').onclick = () => action('leave')
byId('back').onclick = () => action('online')
window.lan.observe(({ version, rooms, lobby, error, pending }) => {
  byId('version').textContent = 'v' + version
  byId('error').textContent = error || ''
  byId('back').hidden = !!lobby
  byId('browser').hidden = !!lobby
  byId('lobby').hidden = !lobby
  if (!lobby) {
    byId('host').disabled = pending
    byId('empty').hidden = rooms.length > 0
    byId('rooms').replaceChildren(
      ...rooms.map(room => {
        const row = el('div', '')
        row.className = 'entry'
        const button = el('button', room.used === room.capacity ? 'Full' : 'Join')
        if (room.version !== version) {
          button.textContent = 'v' + room.version
          button.title = 'Install the same version as the host to join.'
        }
        button.disabled = pending || room.version !== version || room.used === room.capacity
        button.onclick = () => enter('join', room.id)
        row.append(
          el('b', room.name),
          el('span', room.map),
          el('span', room.used + ' / ' + room.capacity),
          button,
        )
        return row
      }),
    )
    return
  }
  const { map, classic, players, local, hosting, active, status, ready, canStart } = lobby
  byId('title').textContent = map?.name || 'Joining game'
  byId('details').textContent = map
    ? [
        'Melee',
        classic ? 'Classic' : 'Casual',
        map.width + ' × ' + map.height,
        players.length + ' / ' + map.slots + ' players',
      ].join('   ·   ')
    : ''
  byId('seats').replaceChildren(
    ...players.map((p, i) => {
      const row = el('div', '')
      row.className = 'entry players'
      const state = el('span', p.ready ? 'Ready' : 'Choosing')
      if (!p.loaded) state.textContent = 'Loading map'
      if (i === 0) state.textContent = 'Host'
      if (p.ready) state.className = 'ready'
      let choice = el('span', races[p.race])
      if (i === local && map && !active) {
        choice = race.cloneNode(true)
        choice.id = 'my-race'
        choice.setAttribute('aria-label', 'Your race')
        choice.value = p.race
        choice.onchange = () => {
          race.value = choice.value
          localStorage.setItem('race', choice.value)
          action('race', choice.value)
        }
      }
      row.append(el('b', p.name + (i === local ? ' (you)' : '')), choice, state)
      return row
    }),
  )
  byId('status').textContent = status
  const leaveText = hosting ? 'End match' : 'Leave match'
  byId('leave').textContent = active ? leaveText : 'Leave lobby'
  const play = byId('play')
  play.hidden = active
  play.disabled = hosting ? !canStart : !players[local]?.loaded
  const readyText = ready ? 'Cancel ready' : 'Ready'
  play.textContent = hosting ? 'Start game' : readyText
  play.onclick = () => action(hosting ? 'start' : 'ready')
})
