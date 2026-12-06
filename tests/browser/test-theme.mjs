// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

// tests/browser/test-theme.mjs — open tests/browser/index.html in a browser
// Tokens, palettes, shades, day and night.

import {describe, assert} from '../kernel.mjs'
import {config} from '../../src/core/config.mjs'
import {MemoryAdapter} from '../../src/adapters/memory.mjs'
import {setTheme, theme, THEME_ITEM, definedPalettes} from '../../src/ui/theme.mjs'
import {bus} from '../../src/core/bus.mjs'
import {css} from '../../src/core/css.mjs'

const sandbox = document.getElementById('sandbox')
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const background = element => getComputedStyle(element).backgroundColor
const color = element => getComputedStyle(element).color

await describe('Theme — palettes and shades', async () => {
  sandbox.innerHTML = `
    <div id="page"></div>
    <div palette="view" id="view"><span id="inner"></span>
      <div shade="deep" id="deep"></div>
      <div palette="module" id="module"></div>
    </div>`
  const $ = id => document.getElementById(id)
  assert('a palette gives its own surface', background($('view')) !== background(document.documentElement))
  assert('every element inside gets the tokens of the block', color($('inner')) === color($('view')))
  assert('a shade darkens the surface, with the hue of the palette around it',
    background($('deep')) !== background($('view')) && background($('deep')).split(' ').at(-1) === background($('view')).split(' ').at(-1))
  assert('a palette inside another one wins for its subtree', background($('module')).endsWith(' 75)'))
  css('[palette="test-game"] { --rc-hue: 140; --rc-chroma: .07; font-family: var(--rc-font-serif); }')
  $('page').setAttribute('palette', 'test-game')
  assert('an application palette sets its parameters', background($('page')).endsWith(' 140)'))
})

await describe('Theme — fonts of the palettes', async () => {
  sandbox.innerHTML = `
    <div palette="header" id="header"><b id="bold"><span id="in-header"></span></b></div>
    <div palette="view" id="view"><div palette="test-serif" id="serif"><span id="in-serif"></span></div></div>`
  const $ = id => document.getElementById(id)
  const family = element => getComputedStyle(element).fontFamily
  const root = getComputedStyle(document.documentElement)
  assert('the families are tokens of the page', ['sans', 'serif', 'mono'].every(name => root.getPropertyValue(`--rc-font-${name}`).trim() !== ''))
  assert('the page has the sans family', family(document.documentElement).includes('system-ui'))
  assert('a palette of Ricochet gives its font', family($('header')).includes('system-ui') && getComputedStyle($('header')).fontWeight === '400')
  assert('the font of a palette is inherited inside it', family($('in-header')) === family($('header')))
  css('[palette="test-serif"] { --rc-hue: 20; --rc-chroma: .05; font-family: var(--rc-font-serif); }')
  assert('an application palette gives its own font', family($('serif')).includes('Georgia') && family($('in-serif')) === family($('serif')))
})

await describe('Theme — states mixed with the surface', async () => {
  sandbox.innerHTML = '<div palette="view"><span id="a" style="background: var(--rc-danger-surface)"></span></div><div palette="module"><span id="b" style="background: var(--rc-danger-surface)"></span></div>'
  assert('the same state differs from one palette to another', background(document.getElementById('a')) !== background(document.getElementById('b')))
})

await describe('Theme — panels and shadows', async () => {
  sandbox.innerHTML = '<span id="p" class="rc-panel rc-shadow-inset" shade="deep">x</span><span id="q" class="rc-shadow-2">y</span>'
  const p = document.getElementById('p')
  const style = getComputedStyle(p)
  assert('rc-panel: a block with rounded corners and a padding', style.display === 'block' && style.borderTopLeftRadius !== '0px' && style.paddingTop !== '0px')
  assert('rc-shadow-inset: a shadow inside', style.boxShadow.includes('inset'))
  assert('rc-shadow-2: a shadow outside', !getComputedStyle(document.getElementById('q')).boxShadow.includes('inset') &&
    getComputedStyle(document.getElementById('q')).boxShadow !== 'none')
  sandbox.innerHTML = ''
})

await describe('Theme — day and night', async () => {
  const events = []
  const onTheme = payload => events.push(payload)
  bus.on('themeChanged', onTheme)
  config.setAdapter(new MemoryAdapter({[THEME_ITEM]: 'system'}))
  await config.load()
  await tick()
  sandbox.innerHTML = '<div palette="view" id="v"></div><div scheme="night" id="n"><div palette="view" id="vn"></div></div>'
  const v = document.getElementById('v')
  setTheme('day')
  await tick()
  const day = background(v)
  assert('day: color-scheme light', document.documentElement.style.colorScheme === 'light' && theme.scheme === 'day')
  setTheme('night')
  await tick()
  assert('night: the surfaces change', background(v) !== day && document.documentElement.style.colorScheme === 'dark')
  assert('themeChanged tells the theme and the scheme', events.at(-1)?.theme === 'night' && events.at(-1)?.scheme === 'night')
  assert('saved in the configuration item', config.get(THEME_ITEM) === 'night')
  setTheme('day')
  await tick()
  assert('scheme="night" forces the night on a block', background(document.getElementById('vn')) !== day && background(document.getElementById('vn')) !== '')
  setTheme('system')
  await tick()
  assert('system: color-scheme follows the computer', document.documentElement.style.colorScheme === 'light dark')
  bus.off('themeChanged', onTheme)
  sandbox.innerHTML = ''
})

await describe('Theme — defined palettes', async () => {
  const find = name => definedPalettes().find(p => p.name === name)
  const first = definedPalettes()
  assert('the page first', first[0].name === '' && first[0].hue === 250 && first[0].chroma === 0.015)
  assert('the palettes of Ricochet, in their layer', find('header')?.hue === 230 && find('view')?.chroma === 0.1 && find('module')?.hue === 75)
  const style = document.createElement('style')
  style.textContent = `[palette="tu-game"] { --rc-hue: 140; --rc-chroma: .07; }
    @media screen { [palette='tu-media'] { --rc-hue: 20; } }
    [palette="tu-a"], [palette=tu-b] { --rc-chroma: .05; }
    .x [palette="tu-no"] { --rc-hue: 1; }
    [palette="tu-color"] { color: red; }`
  document.head.append(style)
  assert('a palette of the application', find('tu-game')?.hue === 140 && find('tu-game')?.chroma === 0.07)
  assert('inside @media, the chroma of the page', find('tu-media')?.hue === 20 && find('tu-media')?.chroma === 0.015)
  assert('a list of palettes', find('tu-a')?.chroma === 0.05 && find('tu-b')?.hue === 250)
  assert('a selector with more than palettes: ignored', find('tu-no') === undefined)
  assert('a rule without hue nor chroma: ignored', find('tu-color') === undefined)
  style.remove()
  assert('read again at each call', find('tu-game') === undefined)
})

await describe('Page — reset, printing, sanitizer', async () => {
  await import('../../src/ui/all.mjs')
  const first = document.head.querySelector('style')
  assert('the order of the layers, first in the page', first?.textContent === '@layer reset, ricochet;')
  const sandbox = document.createElement('div')
  sandbox.innerHTML = '<h3 id="pg-h">t</h3><p id="pg-p">p</p><span id="pg-o" class="print-only-inline">o</span><span id="pg-n" class="not-printable">n</span>'
  document.body.append(sandbox)
  const style = id => getComputedStyle(document.getElementById(id))
  assert('reset: a title has no margin', style('pg-h').marginTop === '0px' && style('pg-p').marginBottom === '0px')
  assert('reset: border-box everywhere', style('pg-p').boxSizing === 'border-box')
  assert('printing: print-only hidden on the screen, not-printable shown', style('pg-o').display === 'none' && style('pg-n').display !== 'none')
  // a rule of the application, outside any layer, wins over the reset
  const own = css('#pg-h { margin-top: 3px; }', {name: 'pg own'})
  assert('the application wins over the reset', style('pg-h').marginTop === '3px')
  own.remove()
  sandbox.remove()
  const {SANITIZER_ALLOW} = await import('../../src/utils/dom.mjs')
  for (const tag of SANITIZER_ALLOW.tags) {
    const attributes = customElements.get(tag)?.observedAttributes ?? []
    assert(`sanitizer: ${tag} and its attributes are allowed`, customElements.get(tag) !== undefined &&
      attributes.every(a => SANITIZER_ALLOW.attributes.includes(a)))
  }
})
