'use strict'
const test = require('brittle')
const path = require('bare-path')
const Localdrive = require('localdrive')
const Helper = require('./helper')

test('pear stage min desktop app', async ({ teardown, ok, comment }) => {
  const dir = Helper.fixture('stage-app-min')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const link = await Helper.touchLink(helper)
  const staging = helper.stage({
    link,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  let appended = null
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagedFiles.push(data.data.message)
    } else if (data?.tag === 'summary') {
      appended = data.data.byteLengthDiff
    }
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  ok(appended?.sizes[0] > 0, 'summary reports the bytes appended')

  const expectedStagedFiles = [
    '/package.json',
    '/app.js',
    '/index.js',
    '/index.html',
    '/node_modules/bare-events/package.json',
    '/node_modules/bare-events/index.js',
    '/node_modules/bare-events/lib/errors.js',
    '/node_modules/ready-resource/package.json',
    '/node_modules/ready-resource/index.js'
  ]

  comment('Broad mirroring includes required files')
  ok(stagedFiles.length >= expectedStagedFiles.length)
  ok(expectedStagedFiles.every((e) => stagedFiles.includes(e)))
})

test('pear stage min desktop app with only and include', async ({ teardown, ok }) => {
  const dir = Helper.fixture('stage-app-min-with-only')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagedFiles.push(data.data.message)
    }
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  ok(stagedFiles.length > 0, 'stage emits byte diffs with only/include config')
})

test('pear stage pear.main file', async ({ teardown, ok, comment }) => {
  const dir = Helper.fixture('stage-pear-main')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)
  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagedFiles.push(data.data.message)
    }
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  const expectedStagedFiles = ['/package.json', '/app.js']

  comment('Broad mirroring includes main files')
  ok(stagedFiles.length >= expectedStagedFiles.length)
  ok(expectedStagedFiles.every((e) => stagedFiles.includes(e)))
})

test('pear stage with ignore', async function ({ ok, is, teardown }) {
  const dir = Helper.fixture('app-with-ignore')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)

  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final
  is(stagingFiles.length, 5)
  ok(stagingFiles.includes('/package.json'))
  ok(stagingFiles.includes('/dep.js'))
  ok(stagingFiles.includes('/index.js'))
  ok(stagingFiles.includes('/ignore-dir1/dont-ignore.txt'))
  ok(stagingFiles.includes('/ignore-dir1/deep-glob-ignore.js'))
})

test('pear stage with glob ignores', async function ({ ok, is, teardown }) {
  const dir = Helper.fixture('app-with-ignore')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)

  const staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    ignore: '/**/*.js'
  })
  teardown(() => Helper.teardownStream(staging))

  const stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  is(stagingFiles.length, 4)
  ok(stagingFiles.includes('/package.json'))
  ok(stagingFiles.includes('/dep.js'))
  ok(stagingFiles.includes('/index.js'))
  ok(stagingFiles.includes('/ignore-dir1/dont-ignore.txt'))
})

test('pear stage with ignore and unignore', async function ({ ok, is, teardown }) {
  const dir = Helper.fixture('app-with-unignore')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()
  const stageLink = await Helper.touchLink(helper)

  let staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  let stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  let staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  is(stagingFiles.length, 9, 'should stage 9 files')
  ok(stagingFiles.includes('/package.json'))
  ok(stagingFiles.includes('/index.js'))
  ok(stagingFiles.includes('/modules-test/prebuilds-example/file.js'))
  ok(stagingFiles.includes('/modules-test/dir1/other.js'))
  ok(stagingFiles.includes('/modules-test/dir1/prebuilds-example/file1.js'))
  ok(stagingFiles.includes('/modules-test/dir1/prebuilds-example/file1.js'))
  ok(stagingFiles.includes('/modules-test/dir2/other/other.js'))
  ok(stagingFiles.includes('/modules-test/dir3/other.js'))
  ok(stagingFiles.includes('/modules-test/dir4/subdir/other.js'))

  staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    purge: false,
    ignore: '!/modules-test/**/prebuilds-example'
  })
  teardown(() => Helper.teardownStream(staging))

  stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  is(stagingFiles.length, 6, 'should stage 6 more files')
  ok(stagingFiles.includes('/modules-test/dir2/prebuilds-example/file1.js'))
  ok(stagingFiles.includes('/modules-test/dir2/prebuilds-example/file2.js'))
  ok(stagingFiles.includes('/modules-test/dir3/prebuilds-example/file1.js'))
  ok(stagingFiles.includes('/modules-test/dir3/prebuilds-example/file2.js'))
  ok(stagingFiles.includes('/modules-test/dir4/subdir/prebuilds-example/file1.js'))
  ok(stagingFiles.includes('/modules-test/dir4/subdir/prebuilds-example/file2.js'))
})

test('pear stage with purge', async function ({ ok, is, comment, teardown, tmp }) {
  const dir = Helper.fixture('app-with-subdir')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  comment('normal stage')
  const stageLink = await Helper.touchLink(helper)

  let staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  let staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(stagingFiles.length, 6, 'should stage 6 files')
  ok(stagingFiles.includes('/package.json'), 'package.json should exist')
  ok(stagingFiles.includes('/index.js'), 'index.js should exist')
  ok(stagingFiles.includes('/purge-file.js'), 'purge-file.js should exist')
  ok(
    stagingFiles.includes('/purge-dir1/purge-dir1-file.js'),
    'purge-dir1/purge-dir1-file.js should exist'
  )
  ok(
    stagingFiles.includes('/purge-dir1/purge-subdir/purge-subdir-file.js'),
    'purge-dir1/purge-subdir/purge-subdir-file.js should exist'
  )
  ok(
    stagingFiles.includes('/purge-dir2/purge-dir2-file.js'),
    'purge-dir2/purge-dir2-file.js should exist'
  )

  comment('check dry-run purge doesnt purge')
  staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: true,
    ignore: 'purge-file.js,purge-dir1,purge-dir2',
    purge: true
  })
  teardown(() => Helper.teardownStream(staging))

  let removed
  staging.on('data', (data) => {
    if (data?.tag === 'summary') {
      removed = data.data.remove
    }
  })

  staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(removed, 0, 'dry-run purge should NOT remove files')

  comment("check ignore doesn't purge")
  staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    ignore: 'purge-file.js,purge-dir1,purge-dir2',
    purge: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff' && data?.data.type === -1) {
      stagedFiles.push(data.data.message)
    }
  })

  staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(stagedFiles.length, 0, 'ignore should NOT purge files')

  comment('check dump')
  await staged.addendum
  const dumpDir = await tmp()

  let dump = await helper.dump({ link: stageLink, dir: dumpDir, force: true })
  teardown(() => Helper.teardownStream(dump))

  let untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete
  const dumped = new Localdrive(dumpDir)
  ok(await dumped.exists('/package.json'), 'package.json should exist')
  ok(await dumped.exists('/index.js'), 'index.js should exist')
  ok(await dumped.exists('/purge-file.js'), 'purge-file.js should exist')
  ok(
    await dumped.exists('/purge-dir1/purge-dir1-file.js'),
    'purge-dir1/purge-dir1-file.js should exist'
  )
  ok(
    await dumped.exists('/purge-dir1/purge-subdir/purge-subdir-file.js'),
    'purge-dir1/purge-subdir/purge-subdir-file.js should exist'
  )
  ok(
    await dumped.exists('/purge-dir2/purge-dir2-file.js'),
    'purge-dir2/purge-dir2-file.js should exist'
  )

  comment('purge')
  staging = helper.stage({
    link: stageLink,
    dir,
    dryRun: false,
    ignore: 'purge-file.js,purge-dir1,purge-dir2',
    purge: true
  })
  teardown(() => Helper.teardownStream(staging))

  const removedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff' && data?.data.type === -1) {
      removedFiles.push(data.data.message)
    }
  })

  staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(removedFiles.length, 4, 'adding ignore without dry-run should purge 4 files')
  ok(removedFiles.includes('/purge-file.js'), 'purge-file.js should be purged')
  ok(
    removedFiles.includes('/purge-dir1/purge-dir1-file.js'),
    'purge-dir1/purge-dir1-file.js should be purged'
  )
  ok(
    removedFiles.includes('/purge-dir1/purge-subdir/purge-subdir-file.js'),
    'purge-dir1/purge-subdir/purge-subdir-file.js should be purged'
  )
  ok(
    removedFiles.includes('/purge-dir2/purge-dir2-file.js'),
    'purge-dir2/purge-dir2-file.js should be purged'
  )

  comment('check dump after purge')
  dump = await helper.dump({ link: stageLink, dir: dumpDir, force: true })
  teardown(() => Helper.teardownStream(dump))
  untilDump = await Helper.pick(dump, [{ tag: 'complete' }])
  await untilDump.complete

  ok(await dumped.exists('/package.json'), 'package.json should exist')
  ok(await dumped.exists('/index.js'), 'index.js should exist')
  ok(!(await dumped.exists('/purge-file.js')), 'purge-file.js should NOT exist')
  ok(
    !(await dumped.exists('/purge-dir1/purge-dir1-file.js')),
    'purge-dir1/purge-dir1-file.js should NOT exist'
  )
  ok(
    !(await dumped.exists('purge-dir1/purge-subdir/purge-subdir-file.js')),
    'purge-dir1/purge-subdir/purge-subdir-file.js should NOT exist'
  )
  ok(
    !(await dumped.exists('/purge-dir2/purge-dir2-file.js')),
    'purge-dir2/purge-dir2-file.js should NOT exist'
  )
})

test('pear stage with purge config', async function ({ ok, is, comment, teardown }) {
  const dir = Helper.fixture('app-with-purge')

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  comment('normal stage')
  const link = await Helper.touchLink(helper)

  let staging = helper.stage({
    link,
    dir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(staging))

  const stagingFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') {
      stagingFiles.push(data.data.message)
    }
  })

  let staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(stagingFiles.length, 4, 'should stage 4 files')
  ok(stagingFiles.includes('/package.json'), 'package.json should exist')
  ok(stagingFiles.includes('/index.js'), 'index.js should exist')
  ok(stagingFiles.includes('/not-purged.js'), 'not-purged.js should exist')
  ok(stagingFiles.includes('/config-purge-file.js'), 'config-purge-file.js should exist')

  comment('purge')
  staging = helper.stage({
    link,
    dir,
    dryRun: false,
    ignore: 'ignored-from-start.js,config-purge-file.js'
  })
  teardown(() => Helper.teardownStream(staging))

  const removedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff' && data?.data.type === -1) {
      removedFiles.push(data.data.message)
    }
  })

  staged = await Helper.pick(staging, [{ tag: 'addendum' }, { tag: 'final' }])
  await staged.final

  is(removedFiles.length, 1, 'should remove 1 file')
  ok(removedFiles.includes('/config-purge-file.js'), 'config-purge-file.js should be purged')
})

test('pear stage versions increase monotonically', async ({ teardown, comment, ok, tmp }) => {
  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const link = await Helper.touchLink(helper)

  const from = new Localdrive(Helper.fixture('versions'))
  const to = new Localdrive(tmpdir)

  const mirror = from.mirror(to)
  await mirror.done()

  comment('staging A')
  const stagingA = helper.stage({
    link,
    dir: tmpdir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(stagingA))
  const stagedA = await Helper.pick(stagingA, [{ tag: 'addendum' }, { tag: 'final' }])
  const addendumA = await stagedA.addendum
  const lengthA = addendumA.version
  await stagedA.final

  comment('staging B')
  await to.put('/index.js', 'module.exports = {}\n')
  const stagingB = helper.stage({
    link,
    dir: tmpdir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(stagingB))
  const stagedB = await Helper.pick(stagingB, [{ tag: 'addendum' }, { tag: 'final' }])
  const addendumB = await stagedB.addendum
  const lengthB = addendumB.version
  await stagedB.final

  ok(lengthA < lengthB, 'second stage version is greater than first')
})

test('pear stage keeps the same key when restaging with new name', async ({
  teardown,
  ok,
  is,
  tmp
}) => {
  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const touching = await helper.touch()
  const touched = await Helper.pick(touching, [{ tag: 'final' }])
  const { key: touchedKey, link } = await touched.final

  const from = new Localdrive(Helper.fixture('minimal'))
  const to = new Localdrive(tmpdir)
  const mirror = from.mirror(to)
  await mirror.done()

  const stagingA = helper.stage({
    link,
    dir: tmpdir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(stagingA))
  const stagedA = await Helper.pick(stagingA, [{ tag: 'addendum' }, { tag: 'final' }])
  const addendumA = await stagedA.addendum
  await stagedA.final

  const manifest = JSON.parse(await to.get('/package.json'))
  manifest.name = 'minimal-updated'
  manifest.version = '2.0.0'
  await to.put('/package.json', JSON.stringify(manifest, null, 2))

  const stagingB = helper.stage({
    link,
    dir: tmpdir,
    dryRun: false
  })
  teardown(() => Helper.teardownStream(stagingB))
  const stagedB = await Helper.pick(stagingB, [{ tag: 'addendum' }, { tag: 'final' }])
  const addendumB = await stagedB.addendum
  await stagedB.final

  is(addendumA.key, touchedKey, 'staged key matches touched link key')
  is(addendumB.key, touchedKey, 'restaged key matches touched link key')
  is(addendumA.key, addendumB.key, 'restaging keeps the same app key')
  ok(addendumB.version > addendumA.version, 'restaging increments app version')
})

test('pear stage folder without package.json', async ({ teardown, ok, is, tmp }) => {
  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const to = new Localdrive(tmpdir)
  await to.put('/index.js', 'module.exports = {}\n')

  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: tmpdir, dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') stagedFiles.push(data.data.message)
  })

  const staged = await Helper.pick(staging, [{ tag: 'staging' }, { tag: 'final' }])
  const info = await staged.staging
  await staged.final

  is(info.name, null, 'staging name is null without a package.json')
  ok(stagedFiles.includes('/index.js'), 'folder without package.json is staged')
})

test('pear stage does not walk up to a parent package.json', async ({
  teardown,
  ok,
  absent,
  tmp
}) => {
  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const to = new Localdrive(tmpdir)
  await to.put('/package.json', JSON.stringify({ name: 'parent', main: 'index.js' }))
  await to.put('/index.js', 'module.exports = {}\n')
  await to.put('/src/app.js', 'module.exports = {}\n')

  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: path.join(tmpdir, 'src'), dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  const stagedFiles = []
  staging.on('data', (data) => {
    if (data?.tag === 'byte-diff') stagedFiles.push(data.data.message)
  })

  const staged = await Helper.pick(staging, [{ tag: 'final' }])
  await staged.final

  ok(stagedFiles.includes('/app.js'), 'subdirectory contents are staged')
  absent(stagedFiles.includes('/package.json'), 'parent package.json is not staged')
  absent(stagedFiles.includes('/index.js'), 'parent files are not staged')
})

test('pear stage with malformed package.json', async ({ teardown, is, fail, plan, tmp }) => {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const to = new Localdrive(tmpdir)
  await to.put('/package.json', '{ "name": "malformed", }')

  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: tmpdir, dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  try {
    const staged = await Helper.pick(staging, [{ tag: 'final' }])
    await staged.final
    fail('stage should error on a malformed package.json')
  } catch (err) {
    is(err.code, 'ERR_INVALID_MANIFEST', 'malformed package.json errors')
  }
})

test('pear stage with a package.json that is not a JSON object', async ({
  teardown,
  is,
  fail,
  plan,
  tmp
}) => {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const to = new Localdrive(tmpdir)
  await to.put('/package.json', '[]')

  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: tmpdir, dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  try {
    const staged = await Helper.pick(staging, [{ tag: 'final' }])
    await staged.final
    fail('stage should error on a non-object package.json')
  } catch (err) {
    is(err.code, 'ERR_INVALID_MANIFEST', 'non-object package.json errors')
  }
})

test('pear stage with a directory that does not exist', async ({
  teardown,
  is,
  fail,
  plan,
  tmp
}) => {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: path.join(tmpdir, 'missing'), dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  try {
    const staged = await Helper.pick(staging, [{ tag: 'final' }])
    await staged.final
    fail('stage should error on a directory that does not exist')
  } catch (err) {
    is(err.code, 'ERR_INVALID_PROJECT_DIR', 'missing directory errors')
  }
})

test('pear stage with a file as the project directory', async ({
  teardown,
  is,
  fail,
  plan,
  tmp
}) => {
  plan(1)

  const helper = new Helper()
  teardown(() => helper.close(), { order: Infinity })
  await helper.ready()

  const tmpdir = await tmp()
  const to = new Localdrive(tmpdir)
  await to.put('/index.js', 'module.exports = {}\n')

  const link = await Helper.touchLink(helper)
  const staging = helper.stage({ link, dir: path.join(tmpdir, 'index.js'), dryRun: false })
  teardown(() => Helper.teardownStream(staging))

  try {
    const staged = await Helper.pick(staging, [{ tag: 'final' }])
    await staged.final
    fail('stage should error when the project directory is a file')
  } catch (err) {
    is(err.code, 'ERR_INVALID_PROJECT_DIR', 'file as project directory errors')
  }
})
