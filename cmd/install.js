'use strict'

const context = require('../context')
const { resolve } = require('bare-path')
const tty = require('bare-tty')
const InstallCmd = require('pear-install/cmd')

module.exports = async function install(cmd) {
  const ipc = context.getIPC()
  const { json, arch, only, to, yes, force } = cmd.flags
  const timeout = (cmd.flags.timeout || 30) * 1000
  const { link } = cmd.args
  const opts = { link, arch, only, to: to ? resolve(to) : to, force, timeout, yes }
  const result = await InstallCmd.output(json, ipc.install(opts))
  if (!result?.confirmationRequired || json || !tty.isTTY(0) || !tty.isTTY(1)) return
  if (!result.verlink || !(await InstallCmd.confirm())) return
  const stream = ipc.install({ ...opts, link: result.verlink, yes: true })
  const installed = await InstallCmd.output(json, stream, true)
  if (installed?.success) Bare.exitCode = 0
}
