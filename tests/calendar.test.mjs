import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {studentDay} from '../web/assets/catalog.js';
import {hasCalendar, departureGap, journeyOptions, nextJourney, upcomingDepartures, shiftDate} from '../web/assets/engine.js';
import {freshness, validateSnapshot} from '../web/assets/validation.js';

const data = JSON.parse(await readFile(new URL('../web/assets/transit.json', import.meta.url)));
const stop = name => Object.values(data.stops).find(s=>s.name.includes(name)).id;
const from = stop('SUNY Cobleskill'), to = stop('Wal-Mart Plaza');

test('the SUNY listing is advisory, with no guessed trips on listed or omitted days', () => {
  const counts = [0,0,0,0,0];
  for(let d='2027-01-01';d<='2027-05-07';d=shiftDate(d,1)){
    if(studentDay(d)){
      counts[Number(d.slice(5,7))-1]++;
      assert.notEqual(new Date(d+'T12:00Z').getUTCDay(),0);
    }
  }
  assert.deepEqual(counts,[11,23,20,26,6]);
  for(const d of ['2027-01-19','2027-02-16','2027-03-15','2027-04-30','2027-05-07'])assert.equal(studentDay(d),true);
  for(const d of ['2027-01-18','2027-02-15','2027-03-10','2027-04-04','2027-05-02'])assert.equal(studentDay(d),false);
  for(const d of ['2027-02-29','2027-05-08','2026-12-31','invalid'])assert.equal(studentDay(d),null);
  assert.deepEqual(journeyOptions(data,from,to,'2027-01-19','06:00',true),{direct:[],transfers:[]});
  assert.equal(nextJourney(data,from,to,'2027-01-18'),null);
  assert.deepEqual(upcomingDepartures(data,from,new Date('2027-01-19T12:00Z')),[]);
});
test('Eastern midnight, partial lookahead, uncovered dates and covered holidays differ', () => {
  assert.equal(freshness(data.meta,new Date('2027-01-01T04:59:59Z')).daysRemaining,0);
  assert.equal(freshness(data.meta,new Date('2027-01-01T05:00:00Z')).expired,true);
  assert.equal(hasCalendar(data,'2026-12-25'),true);
  assert.equal(hasCalendar(data,'2026-12-31'),true);
  assert.equal(hasCalendar(data,'2027-01-01'),false);
  assert.match(departureGap(data,'2026-12-25'),/standard departures/);
  assert.match(departureGap(data,'2026-12-26'),/partly covered/);
  assert.match(departureGap(data,'2027-01-01'),/unavailable/);
});
test('an explicitly added service date only covers that date and service', () => {
  const d=structuredClone(data);
  d.exceptions.push({service_id:'MSa23',date:'20270102',exception_type:'1'});
  d.meta.validUntil='2027-01-02';
  validateSnapshot(d);
  assert.equal(hasCalendar(d,'2027-01-01'),false);
  assert.equal(hasCalendar(d,'2027-01-02'),true);
  assert.equal(hasCalendar(d,'2027-01-02','WD23'),false);
  assert.equal(hasCalendar(d,'2027-01-02','MSa23'),true);
});
