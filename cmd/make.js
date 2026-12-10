'use strict'
const os = require('bare-os')
const { spawn } = require('bare-subprocess')
const { waitForExit } = require('../lib/subprocess')

module.exports = async function make(cmd) {
  const child = spawn('pear-make', cmd.argv.slice(1), {
    cwd: os.cwd(),
    stdio: ['inherit', 'inherit', 'inherit']
  })

  const code = await waitForExit(child)

  if (code !== 0) Bare.exitCode = code
}
