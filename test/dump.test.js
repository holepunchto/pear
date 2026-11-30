'use strict'
const test = require('brittle')
const Localdrive = require('localdrive')
const path = require('bare-path')
const { pathToFileURL } = require('url-file-url')

const constants = require('../constants.js')
const context = require('../context.js')
const Helper = require('./helper')

constants.init('dev', false, null)
const cmd = require('../cmd')

test('pear dump returns ERR_INVALID_INPUT for local paths and file URLs', async function ({
  is,
  plan,
  teardown,
  tmp
}) {
  plan(13)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const root = await tmp()
  const sourceDir = path.join(root, 'source with space')
  const sourceFile = path.join(sourceDir, 'file with space.txt')
  const source = new Localdrive(sourceDir)
  await source.put('/file with space.txt', 'source')
  const dir = path.join(root, 'destination')
  const destination = new Localdrive(dir)
  await destination.put('/existing.txt', 'unchanged')

  const sources = [
    sourceDir,
    sourceFile,
    path.relative('.', sourceDir),
    path.relative('.', sourceFile),
    pathToFileURL(sourceDir).href,
    pathToFileURL(sourceFile).href
  ]

  for (const link of sources) {
    const dump = helper.dump({ link, dir })
    teardown(() => Helper.teardownStream(dump))
    try {
      const untilDump = await Helper.pick(dump, [{ tag: 'final' }])
      await untilDump.final
    } catch (e) {
      is(e.code, 'ERR_INVALID_INPUT')
      is(e.message, 'A valid pear link must be specified.')
    }
  }

  is((await destination.get('/existing.txt')).toString(), 'unchanged')
})

test('pear dump', async function ({ ok, plan, teardown, tmp }) {
  plan(2)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const link = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const out = await tmp()

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link, dir: out })
  teardown(() => Helper.teardownStream(dump))
  const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(out)
  ok(await dumped.exists('/index.js'), 'index.js should exist')
  ok(await dumped.exists('/package.json'), 'package.json should exist')
})

test('pear dump dumping subdirectory', async function ({ ok, absent, plan, teardown, tmp }) {
  plan(4)
  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const baseLink = await Helper.touchLink(helper)
  const staging = helper.stage({
    link: baseLink,
    dir: Helper.fixture('dump'),
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${baseLink}/lib`

  const out = await tmp()

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link, dir: out })
  teardown(() => Helper.teardownStream(dump))
  const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(out)
  absent(await dumped.exists('/index.js'), 'index.js should not exist')
  absent(await dumped.exists('/package.json'), 'package.json should not exist')
  ok(await dumped.exists('/lib/dump.js'), 'lib/dump.js should exist')
  ok(await dumped.exists('/lib/pear.js'), 'lib/pear.js should exist')
})

test('pear dump dumping to existing dir', async function ({ absent, is, plan, teardown, tmp }) {
  plan(3)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const out = await tmp()
  const dumped = new Localdrive(out)
  await dumped.put('/test.txt', 'hello')

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link: stageLink, dir: out })
  teardown(() => Helper.teardownStream(dump))
  try {
    const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
    await untilDump.complete
  } catch (e) {
    is(e.code, 'ERR_DIR_NONEMPTY', 'should error with non-empty directory')
  }

  absent(await dumped.exists('/index.js'), 'index.js should not exist')
  absent(await dumped.exists('/package.json'), 'package.json should not exist')
})

test('pear dump dumping to existing dir with force', async function ({ ok, plan, teardown, tmp }) {
  plan(2)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const link = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final
  const out = await tmp()

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link, dir: out, force: true })
  teardown(() => Helper.teardownStream(dump))
  const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(out)
  ok(await dumped.exists('/index.js'), 'index.js should exist')
  ok(await dumped.exists('/package.json'), 'package.json should exist')
})

test('pear dump dumping a single file', async function ({ ok, absent, is, plan, teardown, tmp }) {
  plan(3)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const link = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const fileLink = `${link}/index.js`

  const out = await tmp()

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link: fileLink, dir: out })
  teardown(() => Helper.teardownStream(dump))
  const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(out)
  ok(await dumped.exists('/index.js'), 'index.js should exist')
  let dirCount = 0
  for await (const _ of dumped.readdir()) dirCount++
  is(dirCount, 1)
  absent(await dumped.exists('/package.json'), 'package.json should not exist')
})

test('pear dump dumping a single file in a subdirectory', async function ({
  ok,
  is,
  plan,
  teardown,
  tmp
}) {
  plan(2)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/lib/dump.js`

  const out = await tmp()

  teardown(() => Helper.gc(out))
  const dump = await helper.dump({ link, dir: out })
  teardown(() => Helper.teardownStream(dump))
  const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(out)
  let dirCount = 0
  for await (const _ of dumped.readdir()) dirCount++
  ok(await dumped.exists('/lib/dump.js'), 'lib/dump.js should exist')
  is(dirCount, 1, 'should have only one file in the lib directory')
})

test('pear dump dumping to stdout', async function ({ ok, plan, teardown }) {
  plan(4)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const dumpedFiles = []
  const dump = await helper.dump({ link: stageLink, dir: '-' })
  teardown(() => Helper.teardownStream(dump))
  for await (const output of dump) {
    if (output.tag === 'file') dumpedFiles.push(output.data.key)
    if (output.tag === 'final') break
  }

  ok(dumpedFiles.includes('/index.js'), 'should print out index.js')
  ok(dumpedFiles.includes('/package.json'), 'should print out package.json')
  ok(dumpedFiles.includes('/lib/pear.js'), 'should print out lib/pear.js')
  ok(dumpedFiles.includes('/lib/dump.js'), 'should print out lib/dump.js')
})

test('pear dump dumping subdirectory to stdout', async function ({ ok, plan, teardown }) {
  plan(2)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/lib`

  const dumpedFiles = []
  const dump = await helper.dump({ link, dir: '-' })
  teardown(() => Helper.teardownStream(dump))
  for await (const output of dump) {
    if (output.tag === 'file') dumpedFiles.push(output.data.key)
    if (output.tag === 'final') break
  }

  ok(dumpedFiles.includes('/pear.js'), 'should print out lib/pear.js as /pear.js')
  ok(dumpedFiles.includes('/dump.js'), 'should print out lib/dump.js as /dump.js')
})

test('pear dump dumping a single file to stdout', async function ({
  ok,
  absent,
  is,
  plan,
  teardown
}) {
  plan(3)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/index.js`

  const dumpedFiles = []
  const dump = await helper.dump({ link, dir: '-' })
  teardown(() => Helper.teardownStream(dump))
  for await (const output of dump) {
    if (output.tag === 'file') dumpedFiles.push(output.data.key)
    if (output.tag === 'final') break
  }

  ok(dumpedFiles.includes('index.js'), 'should print out index.js')
  is(dumpedFiles.length, 1, 'should dump only one file')
  absent(dumpedFiles.includes('package.json'), 'should not print out package.json')
})

test('pear dump dumping a single file in a subdirectory to stdout', async function ({
  ok,
  absent,
  is,
  plan,
  teardown
}) {
  plan(3)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    bare: true
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/lib/pear.js`

  const dumpedFiles = []
  const dump = await helper.dump({ link, dir: '-' })
  teardown(() => Helper.teardownStream(dump))
  for await (const output of dump) {
    if (output.tag === 'file') dumpedFiles.push(output.data.key)
    if (output.tag === 'final') break
  }

  ok(dumpedFiles.includes('pear.js'), 'should print out pear.js')
  is(dumpedFiles.length, 1, 'should dump only one file')
  absent(dumpedFiles.includes('index.js'), 'should not print out index.js')
})

test('pear dump should throw when dumping non-existant filepath', async function ({
  plan,
  teardown,
  exception,
  tmp
}) {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/doesnt-exists.js`

  const out = await tmp()

  teardown(() => Helper.gc(out))
  await exception(async () => {
    const dump = helper.dump({ link, dir: out })
    teardown(() => Helper.teardownStream(dump))
    const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
    await untilDump.complete
  })
})

test('pear dump should throw when dumping non-existant dirpath', async function ({
  plan,
  teardown,
  exception,
  tmp
}) {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const dir = Helper.fixture('dump')
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))
  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const link = `${stageLink}/no-dir`

  const out = await tmp()

  teardown(() => Helper.gc(out))
  await exception(async () => {
    const dump = helper.dump({ link, dir: out })
    teardown(() => Helper.teardownStream(dump))
    const untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
    await untilDump.complete
  })
})

test('pear dump <link> --list', async function ({ alike }) {
  const { calls } = await run(['dump', 'pear://link', '--list'])
  alike(calls, [{ dir: '-', list: true }])
})

test('pear dump <link> without dir is rejected', async function ({ ok, alike }) {
  const { calls, out } = await run(['dump', 'pear://link'])
  alike(calls, [])
  ok(out.includes('<dir> is required'))
})

test('pear dump <link> <dir> --list ignores dir', async function ({ alike }) {
  const { calls } = await run(['dump', 'pear://link', 'dest', '--list'])
  alike(calls, [{ dir: '-', list: true }])
})

async function run(argv) {
  const calls = []
  const ipc = {
    ready() {},
    close() {},
    dump({ dir, list }) {
      calls.push({ dir, list })
      return [{ tag: 'final', data: { success: true } }]
    }
  }
  context.setIPC(ipc)
  const { exitCode } = Bare
  const log = console.log
  let out = ''
  console.log = (msg) => {
    out += msg
  }
  const program = await cmd(ipc, argv)
  await program?.running
  console.log = log
  Bare.exitCode = exitCode
  return { calls, out }
}
