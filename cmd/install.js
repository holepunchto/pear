'use strict'

const context = require('../context')
const { resolve } = require('bare-path')
const InstallCmd = require('pear-install/cmd')
const { isTTY } = require('../lib/terminal.js')

module.exports = async function install(cmd) {
  const ipc = context.getIPC()
  const { json, arch, only, to, yes } = cmd.flags
  const timeout = (cmd.flags.timeout || 30) * 1000
  const { link } = cmd.args
  const params = { link, arch, only, to: to ? resolve(to) : to, timeout }

  let manualConfirm = false
  while (true) {
    const result = await InstallCmd.output(
      json,
      ipc.install({ ...params, yes: yes || manualConfirm }),
      manualConfirm
    )
    if (result.installed || json || !isTTY) break

    if (result.confirmationRequired) {
      const confirmation = await InstallCmd.confirm()
      if (!confirmation) break
      manualConfirm = true
    } else {
      break
    }
  }
}
