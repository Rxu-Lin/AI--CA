import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  executable, seedanceWindow, prepareSeedanceClip, inspectSeedanceVideo, finishSeedanceClip, createSeedancePreview,
} from '../server/seedanceMedia.ts'

const edit = { start: 3, end: 5, keepAudio: true, keepOutside: true }
const ff = (...args) => execFileSync(executable('ffmpeg'), [
  '-nostdin', '-v', 'error', '-threads', '1', ...args,
], { windowsHide: true, timeout: 30000 })
function video(file, color, duration, tone, size = '160x90') {
  ff('-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=24`,
    ...(tone ? ['-f', 'lavfi', '-i', `sine=frequency=${tone}:sample_rate=48000`, '-c:a', 'aac'] : []),
    '-t', String(duration), '-c:v', 'libx264', '-threads', '1', file)
}
function colorAt(file, point) {
  const [r, , b] = ff('-ss', String(point), '-i', file,
    '-frames:v', '1', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')
  return r > 180 ? 'red' : b > 180 ? 'blue' : 'unknown'
}
function toneAt(file, point) {
  const pcm = ff('-ss', String(point), '-i', file, '-t', '0.25', '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
  let crossings = 0
  for (let i = 2; i < pcm.length; i += 2) {
    if (pcm.readInt16LE(i - 2) <= 0 && pcm.readInt16LE(i) > 0) ++crossings
  }
  return crossings * 4
}

test('Seedance timing includes context, validates source and falls back to the complete master for whole-clip edits', () => {
  assert.deepEqual(seedanceWindow(8, edit), { start: 3, end: 5, clipStart: 2, clipEnd: 6, duration: 8 })
  assert.equal(seedanceWindow(8, { ...edit, start: 0, end: 1 }).clipEnd, 4)
  assert.equal(seedanceWindow(8, { ...edit, start: 7, end: 8 }).clipStart, 4)
  assert.equal(seedanceWindow(75, { ...edit, start: 20, end: 50 }).clipEnd, 50)
  assert.equal(seedanceWindow(20, { ...edit, keepOutside: false }).clipEnd, 20)
  assert.throws(() => seedanceWindow(31, { ...edit, keepOutside: false }))
  assert.throws(() => seedanceWindow(10, { ...edit, start: 6 }))
  assert.throws(() => seedanceWindow(10, { ...edit, start: NaN }))
  assert.throws(() => seedanceWindow(3, edit))
  assert.throws(() => seedanceWindow(121, edit))
})

test('Seedance real media pipeline fits durations, protects surrounding frames and chooses the correct audio', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'seedance 片段-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const [source, clip, generated, preserved, swapped, preview, silent, whole, mixed] =
    ['original', 'clip', 'generated', 'keep', 'swap', 'preview', 'silent', 'whole', 'mixed']
      .map(name => path.join(dir, name + '.mp4'))
  video(source, 'red', 8, 440)
  video(generated, 'blue', 4.25, 880, '320x180')
  const { clipStart, clipEnd } = await prepareSeedanceClip(source, clip, edit)
  assert.deepEqual([clipStart, clipEnd], [2, 6])
  const prepared = await inspectSeedanceVideo(clip)
  assert.equal(prepared.duration, 4)
  assert.ok(prepared.width * prepared.height >= 409600)
  assert.equal(prepared.audio, 'aac')

  await finishSeedanceClip(source, generated, preserved, edit)
  assert.equal((await inspectSeedanceVideo(preserved)).duration, 8)
  assert.equal((await inspectSeedanceVideo(preserved)).width, 320)
  assert.deepEqual([0, 2.95, 3, 4.95, 5, 7].map(time => colorAt(preserved, time)),
    ['red', 'red', 'blue', 'blue', 'red', 'red'])
  assert.ok(Math.abs(toneAt(preserved, 4) - 440) < 10)

  await finishSeedanceClip(source, generated, swapped, { ...edit, keepAudio: false })
  for (const [time, tone] of [[1, 440], [4, 880], [6, 440]]) {
    assert.ok(Math.abs(toneAt(swapped, time) - tone) < 10)
  }

  video(silent, 'red', 8)
  await finishSeedanceClip(silent, generated, mixed, { ...edit, keepAudio: false })
  assert.equal(toneAt(mixed, 1), 0)
  assert.ok(Math.abs(toneAt(mixed, 4) - 880) < 10)
  await finishSeedanceClip(silent, source, whole, { ...edit, keepOutside: false })
  assert.equal((await inspectSeedanceVideo(whole)).audio, undefined)

  await createSeedancePreview(swapped, preview)
  const info = await inspectSeedanceVideo(preview)
  assert.equal(info.duration, 8)
  assert.equal(info.codec, 'h264')
  assert.equal(colorAt(preview, 4), 'blue')
})
