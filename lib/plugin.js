'use strict'
const os = require('bare-os')
const fsp = require('bare-fs/promises')
const which = require('bare-which')
const eject = require('bare-standalone-bundle-extract')
const Bundle = require('bare-bundle')
const semver = require('bare-semver')
const b4a = require('b4a')
const errors = require('pear-errors')
const InstallCmd = require('pear-install/cmd')
const { confirmed, ansi, isTTY, stdio } = require('./terminal.js')

module.exports = class Plugin {
  constructor(name, { bin, link, minver, cmd, ipc, argv = [], json = false, yes = false }) {
    this.name = name
    this.bin = bin
    this.link = link
    this.minver = minver
    this.cmd = cmd
    this.ipc = ipc
    this.argv = argv
    this.json = json
    this.yes = yes
  }

  matches(probe, help) {
    return this.cmd === probe || this.cmd.flags.help === true || help.args.command === this.name
  }

  async prepare(probe) {
    if (this.cmd === probe) await this.#ensure()
    else await this.#usage()
  }

  async #manifest() {
    const exe = os.platform === 'win32' ? `${this.bin}.exe` : this.bin
    const found = await which(exe, { nothrow: true })

    if (found === null) return null

    const bundle = eject(await fsp.readFile(found))
    const pkg = bundle === null ? null : Bundle.from(bundle).read('/package.json')

    return pkg === null ? null : JSON.parse(pkg)
  }

  async #usage() {
    const pkg = await this.#manifest()

    if (this.#satisfied(pkg)) {
      if (pkg.command) this.#declare(pkg.command)

      return
    }

    for await (const { tag, data } of this.ipc.dump({
      id: Bare.pid,
      link: `${this.link}/package.json`,
      dir: '-'
    })) {
      if (tag === 'error') break

      if (tag === 'file' && data.value) {
        const ext = JSON.parse(b4a.toString(data.value)).command

        if (ext) this.#declare(ext)

        return
      }
    }

    this.cmd.description = `[ ${ansi.warning} Remote extension. A peer connection is needed for full usage text ]`
  }

  #declare(definition) {
    this.cmd.add(definition)

    for (const [key, value] of Object.entries(definition)) {
      if (key.startsWith('command ') === false || value?.hidden !== true) continue

      this.cmd._getCommand(key.slice('command '.length))?.hide()
    }
  }

  #satisfied(pkg) {
    if (pkg === null) return false

    return semver.Version.parse(pkg.version).compare(semver.Version.parse(this.minver)) >= 0
  }

  async #ensure() {
    const pkg = await this.#manifest()

    if (this.#satisfied(pkg)) return

    const installed = pkg !== null

    if (installed === false && this.yes === false && (this.json || isTTY === false)) {
      throw errors.ERR_NOT_FOUND(
        `The ${this.bin} CLI was not found. Install it with: pear install ${this.link}\nOr pass -y to install without confirming.`
      )
    }

    const offered = installed === false && this.yes === false

    if (offered) {
      const dialog = [
        `${ansi.pear} - pear ${this.name} is installed peer-to-peer on first use`,
        '',
        `Installing ${this.bin} to system for pear ${this.name} to use`,
        '',
        `> pear install ${this.link}`,
        ''
      ].join('\n')

      if ((await confirmed(dialog)) === false) {
        throw errors.ERR_OPERATION_FAILED(
          `${this.bin} was not installed, so pear ${this.name} cannot run`
        )
      }
    }

    if (offered === false && this.json === false) {
      stdio.out.write(`> pear install ${this.link}\n`)
    }

    await InstallCmd.output(this.json, this.ipc.install({ link: this.link, force: true }))

    const now = await this.#manifest()

    if (this.#satisfied(now) === false) {
      throw errors.ERR_OPERATION_FAILED(
        now === null
          ? `${this.bin} was not installed from ${this.link}`
          : `${this.bin} ${now.version} is below the required ${this.minver}`
      )
    }

    if (this.json === false) stdio.out.write(`\n> pear ${this.argv.join(' ')}\n`)
  }
}
