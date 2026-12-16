'use strict'
const test = require('brittle')
const fs = require('bare-fs')
const path = require('bare-path')
const plink = require('pear-link')
const { platform, arch, isWindows } = require('which-runtime')
const tty = require('bare-tty')
const { stdout } = require('bare-process')
const InstallCmd = require('pear-install/cmd')
const context = require('../context')
const install = require('../cmd/install')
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

for (const scenario of ['approval', 'refusal', 'redirected stdout']) {
  test(`pear install CLI: ${scenario}`, async (t) => {
    const ipc = context.getIPC()
    const { isTTY } = tty
    const { confirm } = InstallCmd
    const { write } = stdout
    const { exitCode } = Bare
    const approved = scenario === 'approval'
    const calls = []
    const output = []
    let prompts = 0
    let status
    try {
      tty.isTTY = (fd) => fd === 0 || scenario !== 'redirected stdout'
      stdout.write = (line) => output.push(line)
      InstallCmd.confirm = () => {
        prompts++
        return Promise.resolve(approved)
      }
      context.setIPC({
        install({ link, yes }) {
          calls.push({ link, yes })
          const pending = { success: false, confirmationRequired: true, verlink: 'pinned' }
          return [
            { tag: 'notice', data: { text: 'Demo only.' } },
            { tag: 'final', data: yes ? { success: true } : pending }
          ]
        }
      })
      await install({ args: { link: 'original' }, flags: {} })
      status = Bare.exitCode
    } finally {
      context.setIPC(ipc)
      tty.isTTY = isTTY
      InstallCmd.confirm = confirm
      stdout.write = write
      Bare.exitCode = exitCode
    }
    t.is(status, approved ? 0 : 1)
    t.is(prompts, scenario === 'redirected stdout' ? 0 : 1)
    t.is(output.filter((line) => line.includes('Demo only.')).length, 1, 'notice shown once')
    const expected = [{ link: 'original', yes: undefined }]
    if (approved) expected.push({ link: 'pinned', yes: true })
    t.alike(calls, expected)
  })
}
