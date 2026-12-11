'use strict'
const context = require('../context')
const os = require('bare-os')
const { isAbsolute, resolve } = require('bare-path')
const { ERR_INVALID_INPUT, ERR_INVALID_PROJECT_DIR } = require('pear-errors')
const { outputter, ansi, hint, confirm, isTTY } = require('../lib/terminal.js')
const { byteDiff } = require('../lib/terminal.js')
const { cmdArgs } = require('../argv')
const { parse } = require('../lib/link')
const { localPkg } = require('../lib/package')

const output = outputter('stage', {
  staging: ({ name, link, verlink, current, dir }) => {
    return `\n${ansi.pear} Staging ${ansi.bold(name || dir)}\n\n[  ${ansi.green(link)}  ]\n${ansi.gray(ansi.dim(verlink))}\n\nCurrent: ${ansi.green(current)}\n`
  },
  skipping: ({ reason }) => 'Skipping (' + reason + ')',
  dry: 'NOTE: This is a dry run, no changes will be persisted.\n',
  complete: ({ dryRun }) => {
    return '\n' + ansi.green(dryRun ? 'Staging dry run complete!' : 'Staging complete!') + '\n'
  },
  error: (err) => {
    return `Staging Error (code: ${err.code || 'none'}) ${err.stack}`
  },
  addendum: ({ version, link, verlink }) => {
    return `${ansi.dim(ansi.bold('^'))}Latest: ${ansi.green(version)}\n\n${ansi.gray(ansi.dim(verlink))}\n[  ${ansi.green(link)}  ]\n`
  },
  summary: ({ byteLengthDiff }) => byteDiff(byteLengthDiff),
  ['byte-diff']: byteDiff,
  final: (data) => data
})

module.exports = async function stage(cmd) {
  const ipc = context.getIPC()
  const { dryRun, bare, json, ignore, purge, name, only, skipPackageJson } = cmd.flags
  let truncate = cmd.flags.truncate

  if (truncate !== undefined) {
    truncate = +truncate
    if (Number.isInteger(truncate) === false) {
      throw ERR_INVALID_INPUT('--truncate flag must supply an integer if set')
    }
  }
  const cwd = os.cwd()
  const link = cmd.args.link
  parse(link)

  let { dir = cwd } = cmd.args
  if (isAbsolute(dir) === false) dir = dir ? resolve(os.cwd(), dir) : os.cwd()

  const pkg = await localPkg(dir)

  if (!pkg && !skipPackageJson) {
    if (json || isTTY === false) {
      throw ERR_INVALID_PROJECT_DIR(
        `package.json not found in ${dir}. Pass --skip-package-json to stage without one`
      )
    }
    const dialog =
      ansi.warning +
      `The folder does not contain a valid package.json file. To confirm type "STAGE"\n`
    const ask = `Stage folder without package.json`
    const delim = '?'
    const validation = (value) => value === 'STAGE'
    const msg = '\n' + ansi.cross + ' uppercase STAGE to confirm\n'
    await confirm(dialog, ask, delim, validation, msg)
  }

  const id = Bare.pid
  const stream = ipc.stage({
    id,
    link,
    dir,
    dryRun,
    bare,
    ignore,
    purge,
    name,
    truncate,
    only,
    pkg,
    cmdArgs
  })
  await output(json, stream)

  if (!json) {
    if (dryRun) {
      hint(
        'Dry run only - nothing was persisted. Once the diff looks right, properly stage with:',
        ['pear stage ' + link + ' ' + dir]
      )
    } else {
      hint('Keep the staged version available', ['pear seed ' + link])
      hint('Provision for prerelease, stakeholder preview, QA, or dogfooding', [
        'pear touch',
        'pear provision --dry-run <source-verlink> <target-link> <production-verlink>'
      ])
    }
  }
}
