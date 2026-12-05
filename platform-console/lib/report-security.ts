import {createHmac,timingSafeEqual} from 'node:crypto';
export function isFreshTimestamp(timestamp:string,now=Date.now()){
 const seconds=Number(timestamp);return Number.isSafeInteger(seconds)&&Math.abs(now-seconds*1000)<=300_000;
}
export function matchesReportSignature(secret:Uint8Array,timestamp:string,rawBody:string,signature:string){
 const expected=createHmac('sha256',secret).update(`${timestamp}.${rawBody}`).digest(),hex=signature.replace(/^sha256=/,'');
 return /^[\da-f]{64}$/i.test(hex)&&timingSafeEqual(expected,Buffer.from(hex,'hex'));
}
