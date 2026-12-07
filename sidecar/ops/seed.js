'use strict'
const hypercoreid = require('hypercore-id-encoding')
const speedometer = require('speedometer')
const safetyCatch = require('safety-catch')
const debounceify = require('debounceify')
const { ERR_INVALID_INPUT, ERR_OPERATION_FAILED } = require('pear-errors')
const Opstream = require('../lib/opstream')
const Hyperdrive = require('hyperdrive')
const Replicator = require('../lib/replicator')
const { createClient, requestCores } = require('../lib/blind-peer')
const { parse } = require('../../lib/link')

module.exports = class Seed extends Opstream {
  constructor(...args) {
    super((...args) => this.#op(...args), ...args)
  }

  _stats({ drive, name, semver, uptime } = {}) {
    const { swarm } = this.sidecar
    const totalConnections = swarm.connections.size
    const { dht } = swarm
    const core = drive.core
    const blobs = drive.blobs?.core

    return {
      tag: 'stats',
      data: {
        firewalled: dht.bootstrapped ? (dht.firewalled ? true : false) : undefined,
        peers: core.peers.length,
        driveKey: drive.key ? hypercoreid.encode(drive.key) : undefined,
        driveFork: core.fork,
        driveSynced: core.core.bitfield.countSet(0, core.length) ?? 0,
        driveLength: core.length ?? 0,
        blobsSynced: blobs?.core.bitfield.countSet(0, blobs.length) ?? 0,
        blobsLength: blobs?.length ?? 0,
        blobsByteLength: blobs?.byteLength ?? 0,
        name,
        semver,
        discoveryKey: drive.discoveryKey ? hypercoreid.encode(drive.discoveryKey) : undefined,
        contentKey: drive.contentKey ? hypercoreid.encode(drive.contentKey) : 'pending',
        whoami: hypercoreid.encode(this.sidecar.keyPair.publicKey),
        uptime,
        upload: {
          totalBytes: this.stats.totals.upload.bytes,
          totalBlocks: this.stats.totals.upload.blocks,
          speed: this.stats.speed.upload.bytes()
        },
        download: {
          totalBytes: this.stats.totals.download.bytes,
          totalBlocks: this.stats.totals.download.blocks,
          speed: this.stats.speed.download.bytes()
        },
        natType: dht.bootstrapped ? (dht.port ? 'Consistent' : 'Random') : undefined,
        connections: totalConnections,
        dht: {
          bootstrapped: dht.bootstrapped,
          degraded: dht.degraded,
          online: dht.online
        }
      }
    }
  }

  #op(params = {}) {
    const { promise, resolve, reject } = Promise.withResolvers()
    this.session.teardown(resolve)
    this.#seed(params, reject).catch(reject)
    return promise
  }

  async #seed(
    { link, cmdArgs, untilSync = [], blindPeer, tail = false, statsInterval = 500 } = {},
    onloss
  ) {
    if (
      untilSync &&
      (!Array.isArray(untilSync) || untilSync.some((k) => !hypercoreid.isValid(k)))
    ) {
      throw ERR_INVALID_INPUT('--until-sync <key> must supply a valid z32 key')
    }
    if (blindPeer && !hypercoreid.isValid(blindPeer)) {
      throw ERR_INVALID_INPUT('--blind-peer <key> must supply a valid z32 key')
    }
    if (tail && (untilSync?.length || blindPeer)) {
      throw ERR_INVALID_INPUT(
        '--tail cannot be combined with --until-sync or --blind-peer, which need the full history'
      )
    }

    const { client, session } = this
    const parsed = parse(link)
    const key = parsed?.drive.key
    // --tail: the link decides what is seeded (latest version, a path, or a
    // pinned verlink). Without it, the full history, as before.
    const pathname = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/'
    const pinned = Number.isInteger(parsed.drive.length) ? parsed.drive.length : null
    const startTime = Date.now()

    // not an app but a long running process, setting userData for restart recognition:
    client.userData = { state: { cmdArgs, flags: { link, untilSync, blindPeer, tail } } }

    this.push({ tag: 'seeding', data: { key: hypercoreid.encode(key), link } })
    await this.sidecar.ready()

    const corestore = this.sidecar.getCorestore()
    await corestore.ready()

    const drive = await session.add(new Hyperdrive(corestore, key))
    if (session.closed || drive.closing) return

    drive.core.on('peer-add', (peer) => {
      this.push({
        tag: 'peer-add',
        data: hypercoreid.encode(peer.remotePublicKey)
      })
    })
    drive.core.on('peer-remove', (peer) => {
      this.push({
        tag: 'peer-remove',
        data: hypercoreid.encode(peer.remotePublicKey)
      })
    })

    this.stats = {
      totals: {
        upload: { blocks: 0, bytes: 0 },
        download: { blocks: 0, bytes: 0 }
      },
      speed: {
        upload: { bytes: speedometer() },
        download: { bytes: speedometer() }
      }
    }

    drive.db.core.on('upload', (index, byteLength) => {
      LOG.trace('seed', `Uploading db block ${index} - ${byteLength}`)
      this.stats.totals.upload.blocks += 1
      this.stats.totals.upload.bytes += byteLength
      this.stats.speed.upload.bytes(byteLength)
    })
    drive.db.core.on('download', (index, byteLength) => {
      LOG.trace('seed', `Downloading db block ${index} - ${byteLength}`)
      this.stats.totals.download.blocks += 1
      this.stats.totals.download.bytes += byteLength
      this.stats.speed.download.bytes(byteLength)
    })

    if (!drive.opened) throw new Error('Cannot open Hyperdrive')

    if (!this.sidecar.swarm || this.sidecar.swarm.destroyed) throw announcementError(link)

    const replicator = new Replicator(drive)
    const monitor = setInterval(() => {
      if (
        !this.sidecar.swarm ||
        this.sidecar.swarm.destroyed ||
        (replicator.discovery && !replicator.isAnnouncing)
      ) {
        onloss(announcementError(link))
      }
    }, 500)
    session.teardown(() => {
      clearInterval(monitor)
      return replicator.discovery?.destroy()
    })

    await replicator.join(this.sidecar.swarm, { server: true, client: true })
    if (drive.closing) return
    if (!replicator.isAnnouncing) throw announcementError(link)
    this.push({ tag: 'announced' })

    drive.db.core.download({ start: 0, end: -1 })

    let name = ''
    let semver = ''
    const updateManifest = debounceify(async () => {
      const manifest = await drive.get('/package.json')
      const pkg = manifest ? JSON.parse(manifest) : {}
      name = pkg.name ?? ''
      semver = pkg.version ?? ''
    })
    const onUpdate = () => updateManifest().catch(safetyCatch)
    drive.core.on('append', onUpdate)
    drive.core.on('truncate', onUpdate)
    await updateManifest()
    if (drive.closing) return

    this._statsInterval = setInterval(() => {
      if (!replicator.isAnnouncing) return
      const uptime = Date.now() - startTime
      this.push(this._stats({ drive, name, semver, uptime }))
    }, statsInterval)
    this.session.teardown(() => {
      clearInterval(this._statsInterval)
      drive.core.off('append', onUpdate)
      drive.core.off('truncate', onUpdate)
    })

    const blobs = await drive.getBlobs()
    if (drive.closing) return
    blobs.core.on('upload', (index, byteLength) => {
      LOG.trace('seed', `Uploading blob block ${index} - ${byteLength}`)
      this.stats.totals.upload.blocks += 1
      this.stats.totals.upload.bytes += byteLength
      this.stats.speed.upload.bytes(byteLength)
    })
    blobs.core.on('download', (index, byteLength) => {
      LOG.trace('seed', `Downloading blob block ${index} - ${byteLength}`)
      this.stats.totals.download.blocks += 1
      this.stats.totals.download.bytes += byteLength
      this.stats.speed.download.bytes(byteLength)
    })
    if (!tail) {
      blobs.core.download({ start: 0, end: -1 })
    } else if (pinned !== null) {
      // pear://<fork>.<length>.<key>[/path]: exactly that version, not following
      const checkout = drive.checkout(pinned)
      const download = checkout.download(pathname)
      session.teardown(async () => {
        download.destroy()
        await checkout.close()
      })
    } else {
      // pear://<key>[/path]: the latest version, re-targeted on every update
      let download = null
      const onVersion = () => {
        const previous = download
        download = drive.download(pathname)
        download.ready().catch(safetyCatch)
        if (previous) previous.destroy()
      }
      drive.core.on('append', onVersion)
      drive.core.on('truncate', onVersion)
      session.teardown(() => {
        drive.core.off('append', onVersion)
        drive.core.off('truncate', onVersion)
        if (download) download.destroy()
      })
      onVersion()
    }

    this.push({ tag: 'key', data: hypercoreid.encode(drive.key) })

    if (blindPeer) {
      const client = createClient(this.sidecar.swarm.dht, corestore, blindPeer)
      session.teardown(() => client.close().catch(safetyCatch))
      await requestCores(client, [drive.db.core, blobs.core], {
        peerKey: blindPeer,
        announce: true,
        onAddingCore: (data) => this.push({ tag: 'adding-core', data }),
        onConfirmingCore: (data) => this.push({ tag: 'confirming-core', data }),
        onAddedCore: (data) => this.push({ tag: 'added-core', data }),
        teardown: (fn) => session.teardown(fn)
      })
      untilSync.push(blindPeer)
    }

    if (untilSync?.length) {
      const synced = (core, key) => {
        const peer = core.peers.find((peer) => hypercoreid.normalize(peer.remotePublicKey) === key)
        return peer && peer.remoteContiguousLength >= core.length
      }

      for (const key of untilSync.map(hypercoreid.normalize)) {
        while (!synced(drive.db.core, key) || (blobs.core.length && !synced(blobs.core, key))) {
          if (drive.closing) return
          await new Promise((resolve) => setTimeout(resolve, 20))
        }

        LOG.info(
          'seed',
          `synced drive ${hypercoreid.encode(drive.key)} with ${key} (length db: ${drive.db.core.length} blob: ${blobs.core.length})`
        )
        this.push({ tag: 'peer-sync', data: key })
      }

      LOG.info('seed', `--until-sync ${untilSync} completed`)
      await this.session.close()
    }
  }
}

function announcementError(link) {
  return ERR_OPERATION_FAILED(`Swarm announcement stopped for ${link}`)
}
