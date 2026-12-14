import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  parseTimetableText,
} from '../src/services/timetableParser.ts';

const TEST_TIMETABLE_FIXTURE = `Monday 09:00-10:00 CS301 Operating Systems Theory Room LH-201 Div A
Monday 10:15-11:15 CS302 Database Management Systems Theory Room LH-202 Div A
Monday 14:00-16:00 CS301 Operating Systems Lab Room Lab-3 Div A Batch B1
Tuesday 09:00-10:00 CS303 Computer Networks Theory Room LH-204 Div A
Tuesday 11:15-12:15 CS304 Artificial Intelligence Theory Room CR-105 Div A
Wednesday 10:00-11:00 CS305 Software Engineering Theory Room LH-201 Div A
Wednesday 14:00-16:00 CS302 Database Management Systems Lab Room Lab-1 Div A Batch B1
Thursday 09:00-10:00 CS301 Operating Systems Theory Room LH-201 Div A
Thursday 11:00-13:00 CS303 Computer Networks Lab Room Net-Lab Div A Batch B1
Friday 09:00-10:00 CS304 Artificial Intelligence Theory Room CR-105 Div A
Friday 10:15-11:15 CS305 Software Engineering Theory Room LH-203 Div A`;

describe('timetableParser extraction for theory and practical/lab sessions', () => {
  it('parses all sample theory and lab rows with days, times, divisions, and batches', () => {
    const result = parseTimetableText(TEST_TIMETABLE_FIXTURE);
    assert.equal(result.records.length, 11);

    const theoryRows = result.records.filter((r) => r.sessionType === 'theory');
    const labRows = result.records.filter((r) => r.sessionType === 'practical');
    assert.equal(theoryRows.length, 8);
    assert.equal(labRows.length, 3);

    const monLab = labRows.find((r) => r.dayOfWeek === 1);
    assert.equal(monLab?.startTime, '14:00');
    assert.equal(monLab?.endTime, '16:00');
    assert.equal(monLab?.subjectCode, 'CS301');
    assert.equal(monLab?.batch, 'B1');
    assert.equal(monLab?.division, 'A');
  });

  it('skips break lines and flags incomplete lines for manual verification instead of inventing times', () => {
    const raw = [
      'Monday',
      '12:00-13:00 Lunch Break',
      '09:00-10:00 CS401 Distributed Systems Room LH-101',
      'Tuesday CS402 Machine Learning Lab',
    ].join('\n');

    const result = parseTimetableText(raw);
    assert.equal(result.records.length, 2);

    const valid = result.records[0];
    assert.equal(valid?.dayOfWeek, 1);
    assert.equal(valid?.startTime, '09:00');
    assert.equal(valid?.endTime, '10:00');

    const missingTimes = result.records[1];
    assert.equal(missingTimes?.dayOfWeek, 2);
    assert.equal(missingTimes?.startTime, null);
    assert.equal(missingTimes?.endTime, null);
    assert.equal(missingTimes?.needsReview, true);
  });

  it('extracts alphanumeric batches like 4P1 and multi-batch labs without colliding with subject codes or rooms', () => {
    const raw = [
      'Mon 09:00-10:00 25CAES211 Digital Logic Theory Div P Room CR-102',
      'Mon 11:00-13:00 25CAMJ210 Operating System Practical Div P 4P1 Room Lab-2',
      'Mon 14:00-16:00 CS302 DBMS Div P Batch P1/P2 Room Lab-1',
    ].join('\n');

    const result = parseTimetableText(raw);
    assert.equal(result.records.length, 3);
    assert.equal(result.records[0]?.sessionType, 'theory');
    assert.equal(result.records[0]?.batch, null);
    assert.equal(result.records[1]?.sessionType, 'practical');
    assert.equal(result.records[1]?.batch, '4P1');
    assert.equal(result.records[1]?.division, 'P');
    assert.equal(result.records[2]?.sessionType, 'practical');
    assert.equal(result.records[2]?.batch, 'P1/P2');
  });
});
