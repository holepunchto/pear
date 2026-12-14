'use strict'
const test = require('brittle')
const fs = require('bare-fs')
const path = require('bare-path')
const plink = require('pear-link')
const { platform, arch, isWindows } = require('which-runtime')
const Helper = require('./helper')

test('pear install retries the reviewed revision after confirmation', async (t) => {
  const helper = new Helper()
  t.teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const disclaimer = { text: 'Demo only.', prompt: true }
  const { link, drive } = await Helper.createDrive(t, {
    pkg: { name: 'prototype', bin: 'index.js', pear: { disclaimer } }
  })
  const bin = isWindows ? 'prototype.exe' : 'prototype'
  const file = `/by-arch/${platform}-${arch}/app/${bin}`
  await drive.put(file, Buffer.from('original'))
  const to = await t.tmp()
  const { notice, final } = await Helper.pick(helper.install({ link, to }), [
    { tag: 'notice' },
    { tag: 'final' }
  ])
  t.ok((await notice).text.includes(disclaimer.text))
  const result = await final
  t.is(result.success, false)
  t.ok(result.confirmationRequired)
  t.is(result.verlink, plink.serialize({ drive: drive.core }))
  t.alike(fs.readdirSync(to), [], 'nothing written before confirmation')

  await drive.put(file, Buffer.from('updated'))
  const retry = helper.install({ link: result.verlink, to, yes: true })
  t.ok((await Helper.pick(retry, { tag: 'final' })).success)
  t.is(fs.readFileSync(path.join(to, bin), 'utf8'), 'original')
})
