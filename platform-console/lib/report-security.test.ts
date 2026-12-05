import {createHmac} from 'node:crypto';
import {isFreshTimestamp,matchesReportSignature} from './report-security';
describe('signed report authentication',()=>{
 const secret=Buffer.from('platform-lender-test-signing-key'),timestamp='1796490000',body='{"period_start":"2026-12-01","collected":"201.00"}';
 const signature=createHmac('sha256',secret).update(`${timestamp}.${body}`).digest('hex');
 it('accepts a current HMAC and rejects a bad signature',()=>{
  expect(matchesReportSignature(secret,timestamp,body,`sha256=${signature}`)).toBe(true);
  expect(matchesReportSignature(secret,timestamp,body,'0'.repeat(64))).toBe(false);
 });
 it('accepts only timestamps inside the five minute window',()=>{
  const now=1796490000*1000;
  expect(isFreshTimestamp(String(now/1000),now)).toBe(true);
  expect(isFreshTimestamp(String(now/1000-301),now)).toBe(false);
  expect(isFreshTimestamp('not-a-time',now)).toBe(false);
 });
});
