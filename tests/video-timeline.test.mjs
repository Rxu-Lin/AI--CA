import assert from 'node:assert/strict'
import test from 'node:test'
import { adjustSelection, selectionAt, timelineClock } from '../src/videoTimeline.ts'

test('Seedance edit ranges respect source boundaries and the 1 to 30 second selection limit', () => {
  assert.deepEqual(selectionAt(10), {start: 0, end: 3})
  assert.deepEqual(selectionAt(8.766, 2, 12), {start: 2, end: 8.7})
  assert.deepEqual(selectionAt(8.766, 10, 12), {start: 7.7, end: 8.7})
  assert.deepEqual(selectionAt(120, -3, 59), {start: 0, end: 30})
  assert.deepEqual(selectionAt(60, 23, 22), {start: 23, end: 24})
})

test('drag handles clamp their edge without shifting the opposite edge', () => {
  const range = {start: 31.2, end: 39.7}
  assert.deepEqual(adjustSelection(range, 'start', 60, 80), {start: 38.7, end: 39.7})
  assert.deepEqual(adjustSelection(range, 'start', 1, 80), {start: 9.7, end: 39.7})
  assert.deepEqual(adjustSelection(range, 'end', 61.9, 80), {start: 31.2, end: 61.2})
  assert.deepEqual(adjustSelection(range, 'end', 19.9, 80), {start: 31.2, end: 32.2})
  assert.deepEqual(adjustSelection(range, 'move', NaN, 80), range)
})

test('moving the selection preserves its width at the start and end of a clip', () => {
  const range = {start: 3, end: 6.2}
  assert.deepEqual(adjustSelection(range, 'move', -1, 15), {start: 0, end: 3.2})
  assert.deepEqual(adjustSelection(range, 'move', 13, 15.6), {start: 12.4, end: 15.6})
  assert.deepEqual(adjustSelection(range, 'move', 5, 15), {start: 5, end: 8.2})
})

test('timecodes carry rounding into the next minute', () => {
  assert.equal(timelineClock(9.142), '00:09.1')
  assert.equal(timelineClock(59.97), '01:00.0')
  assert.equal(timelineClock(120), '02:00.0')
})
