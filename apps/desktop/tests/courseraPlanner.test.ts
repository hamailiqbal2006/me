import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCourseraLink,localDateTimeToUnixSeconds,localDateTimeInput,isBlockToday} from '../src/learn/courseraPlanner.ts';

test('normalizes course and lesson links and removes tracking data',()=>{
  const root='https://www.coursera.org/learn/python';
  assert.deepEqual(parseCourseraLink(' https://coursera.org/learn/python/?utm_source=private#week1 '), {slug:'python',courseUrl:root,lessonUrl:root});
  assert.deepEqual(parseCourseraLink(root+'/lecture/AbC123/intro?foo=bar'), {slug:'python',courseUrl:root,lessonUrl:root+'/lecture/AbC123/intro'});
});
test('rejects unsafe and unsupported links',()=>{
  for(const url of ['http://coursera.org/learn/python','https://coursera.org.evil.test/learn/python','https://coursera.org@evil.test/learn/python','https://www.coursera.org:444/learn/python','https://www.coursera.org/learn/python/../other','https://www.coursera.org/learn/python/%2F','https://www.coursera.org/learn/python//lecture','https://www.coursera.org/specializations/python','https://www.coursera.org/learn/','javascript:alert(1)']) assert.throws(()=>parseCourseraLink(url),undefined,url);
});
test('local date/time round trips and invalid date/time is rejected',()=>{
  const v='2030-12-26T19:45';
  assert.equal(localDateTimeInput(localDateTimeToUnixSeconds(v)),v);
  for(const v of ['2030-02-30T14:00','2030-12-26T24:00','2030-13-01T00:00','bad','2030-12-26T12:60']) assert.throws(()=>localDateTimeToUnixSeconds(v),undefined,v);
});
test('Today is evaluated using calendar boundaries in local time',()=>{
  const now=new Date(2030,11,26,12);
  assert.equal(isBlockToday(localDateTimeToUnixSeconds('2030-12-26T00:00'),now),true);
  assert.equal(isBlockToday(localDateTimeToUnixSeconds('2030-12-26T23:59'),now),true);
  assert.equal(isBlockToday(localDateTimeToUnixSeconds('2030-12-27T00:00'),now),false);
  assert.equal(isBlockToday(localDateTimeToUnixSeconds('2030-12-25T23:59'),now),false);
});
