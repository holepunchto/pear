'use strict'
const plink = require('pear-link')
const hypercoreid = require('hypercore-id-encoding')
const { ERR_INVALID_LINK, ERR_INVALID_MANIFEST } = require('pear-errors')
const fs = require('bare-fs')
const os = require('bare-os')
const path = require('bare-path')
const Corestore = require('corestore')
const Hyperdrive = require('hyperdrive')
const Opstream = require('../lib/opstream')
const Replicator = require('../lib/replicator')
const { parse } = require('../../lib/link')

module.exports = class Provision extends Opstream {
  constructor(...args) {
    super((...args) => this.#op(...args), ...args)
  }

  async #op({ sourceVerlink, targetLink, productionVerlink, dryRun, cooldown = 10_000 }) {
    const source = parse(sourceVerlink, 'source verlink')
    if (source.drive.length === null) {
      throw ERR_INVALID_LINK('sourceVerlink must be versioned', {
        link: sourceVerlink
      })
    }

    const target = dryRun ? null : parse(targetLink, 'target link')
    const production = parse(productionVerlink, 'production verlink')
    if (production.drive.length === null) {
      throw ERR_INVALID_LINK('productionVerlink must be versioned', {
        link: productionVerlink
      })
    }

    const { sidecar, session } = this
    await sidecar.ready()

    const prod = await session.add(new Hyperdrive(sidecar.getCorestore(), production.drive.key))

    const from = await session.add(new Hyperdrive(sidecar.getCorestore(), source.drive.key))

    let to
    if (dryRun) {
      const tmp = path.join(os.tmpdir(), 'pear-provision-' + Math.random().toString(16).slice(2))
      const store = new Corestore(tmp)
      to = new Hyperdrive(store)
      session.teardown(async () => {
        await to.close()
        await store.close()
        await fs.promises.rm(tmp, { recursive: true, force: true })
      })
      await to.ready()
    } else {
      to = new Hyperdrive(sidecar.getCorestore({ writable: true }), target.drive.key, {
        compat: false
      })
      await session.add(to)
    }

    const join = (drive, server) => {
      if (session.closed) return
      return session.add(Replicator.openDiscovery(drive, sidecar.swarm, { client: true, server }))
    }
    if (!dryRun) await join(to, true)
    await join(from, false)
    await join(prod, false)
    if (session.closed) return

    if (prod.core.length === 0 && production.drive.length !== 0) {
      await new Promise((resolve) => prod.core.once('append', () => resolve()))
    }

    prod.core.download()

    this.push({ tag: 'syncing', data: { type: 'metadata' } })

    while (to.core.length < prod.core.length) {
      await to.core.append(await prod.core.get(to.core.length))
      this.push({
        tag: 'blocks',
        data: {
          type: 'metadata',
          targetLength: to.core.length,
          productionLength: prod.core.length
        }
      })
    }
    this.push({ tag: 'synced', data: { type: 'metadata' } })

    await to.getBlobs()
    if (prod.core.length > 0) {
      await prod.getBlobs()
      prod.blobs.core.download()

      this.push({ tag: 'syncing', data: { type: 'blobs' } })

      while (to.blobs.core.length < prod.blobs.core.length) {
        await to.blobs.core.append(await prod.blobs.core.get(to.blobs.core.length))
        this.push({
          tag: 'blocks',
          data: {
            type: 'blobs',
            targetLength: to.blobs.core.length,
            productionLength: prod.blobs.core.length
          }
        })
      }
      this.push({ tag: 'synced', data: { type: 'blobs' } })
    }

    const co = from.checkout(source.drive.length || from.core.length)
    await co.ready()

    let changes = 0

    this.push({ tag: 'diffing' })
    for await (const diff of co.mirror(to, { dryRun: true, batch: true })) {
      changes++
      if (diff.op === 'add') {
        this.push({
          tag: 'byte-diff',
          data: { type: 1, sizes: [diff.bytesAdded], message: diff.key }
        })
      } else if (diff.op === 'change') {
        this.push({
          tag: 'byte-diff',
          data: {
            type: 0,
            sizes: [-diff.bytesRemoved, diff.bytesAdded],
            message: diff.key
          }
        })
      } else if (diff.op === 'remove') {
        this.push({
          tag: 'byte-diff',
          data: { type: -1, sizes: [-diff.bytesRemoved], message: diff.key }
        })
      }
    }
    const pkg = JSON.parse(await co.get('/package.json'))

    if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) {
      throw new ERR_INVALID_MANIFEST('Source has non-production SemVer', {
        version: pkg.version
      })
    }

    this.push({
      tag: 'diffed',
      data: {
        changes,
        semver: pkg.version,
        source: {
          core: {
            id: co.core.id,
            length: co.core.length,
            hash: hypercoreid.encode(await co.core.treeHash())
          },
          blobs: {
            id: co.blobs.core.id,
            length: co.blobs.core.length,
            hash: hypercoreid.encode(await co.blobs.core.treeHash())
          }
        },
        target: {
          core: {
            id: to.core.id,
            length: to.core.length,
            hash: hypercoreid.encode(await to.core.treeHash())
          },
          blobs: {
            id: to.blobs.core.id,
            length: to.blobs.core.length,
            hash: hypercoreid.encode(await to.blobs.core.treeHash())
          }
        }
      }
    })

    if (dryRun) {
      this.push({ tag: 'dry' })
      return
    }

    this.push({ tag: 'cooldown', data: { time: cooldown } })
    await new Promise((resolve) => setTimeout(resolve, cooldown))
    this.push({ tag: 'staging' })

    const toBlobs = await to.getBlobs()
    const beforeBytes = toBlobs.core.byteLength

    for await (const diff of co.mirror(to, { batch: true, dedup: true })) {
      changes++
      if (diff.op === 'add') {
        this.push({
          tag: 'byte-diff',
          data: { type: 1, sizes: [diff.bytesAdded], message: diff.key }
        })
      } else if (diff.op === 'change') {
        this.push({
          tag: 'byte-diff',
          data: {
            type: 0,
            sizes: [-diff.bytesRemoved, diff.bytesAdded],
            message: diff.key
          }
        })
      } else if (diff.op === 'remove') {
        this.push({
          tag: 'byte-diff',
          data: { type: -1, sizes: [-diff.bytesRemoved], message: diff.key }
        })
      }
    }

    const byteLengthDiff = toBlobs.core.byteLength - beforeBytes

    this.push({
      tag: 'staged',
      data: {
        changes,
        byteLengthDiff: {
          type: Math.sign(byteLengthDiff),
          sizes: [byteLengthDiff],
          message: 'Appended'
        }
      }
    })

    const fields = ['manifest', 'metadata', 'platformVersion']

    for (const field of fields) {
      const src = await co.db.get(field)
      const dst = await to.db.get(field)

      if (!src && !dst) {
        continue
      }

      if (!src && dst) {
        this.push({ tag: 'unsetting', data: { field } })
        await to.db.del(field)
        continue
      }

      if ((src && !dst) || JSON.stringify(src.value) !== JSON.stringify(dst.value)) {
        this.push({ tag: 'setting', data: { field, value: src.value } })
        await to.db.put(field, src.value)
      }
    }

    this.final = {
      source: {
        core: {
          id: co.core.id,
          length: co.core.length,
          hash: hypercoreid.encode(await co.core.treeHash())
        },
        blobs: {
          id: co.blobs.core.id,
          length: co.blobs.core.length,
          hash: hypercoreid.encode(await co.blobs.core.treeHash())
        },
        link: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: co.core.id
          }
        }),
        verlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: co.core.id,
            fork: co.core.fork,
            length: co.core.length
          }
        }),
        hashlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: co.core.id,
            fork: co.core.fork,
            length: co.core.length,
            hash: await co.core.treeHash()
          }
        })
      },
      target: {
        core: {
          id: to.core.id,
          length: to.core.length,
          hash: hypercoreid.encode(await to.core.treeHash())
        },
        blobs: {
          id: to.blobs.core.id,
          length: to.blobs.core.length,
          hash: hypercoreid.encode(await to.blobs.core.treeHash())
        },
        link: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: to.core.id
          }
        }),
        verlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: to.core.id,
            fork: to.core.fork,
            length: to.core.length
          }
        }),
        hashlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: to.core.id,
            fork: to.core.fork,
            length: to.core.length,
            hash: await to.core.treeHash()
          }
        })
      },
      production: {
        core: {
          id: prod.core.id,
          length: prod.core.length,
          hash: hypercoreid.encode(await prod.core.treeHash())
        },
        blobs:
          production.drive.length === 0 && prod.blobs === null
            ? {}
            : {
                id: prod.blobs.core.id,
                length: prod.blobs.core.length,
                hash: hypercoreid.encode(await prod.blobs.core.treeHash())
              },
        link: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: prod.core.id
          }
        }),
        verlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: prod.core.id,
            fork: prod.core.fork,
            length: prod.core.length
          }
        }),
        hashlink: plink.serialize({
          protocol: 'pear:',
          drive: {
            key: prod.core.id,
            fork: prod.core.fork,
            length: prod.core.length,
            hash: await prod.core.treeHash()
          }
        })
      }
    }
  }
}
