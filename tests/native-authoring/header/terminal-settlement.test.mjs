import {test, vi} from 'vitest';import assert from 'node:assert/strict';
import {settleTerminalReads} from './terminal-settlement.mjs';
function fixture(){const state={pending:0,challenges:0,busy:0,epoch:1},events=[];let held;return{state,events,hold:e=>held=e,options:{fence:async()=>events.push({phase:'fenced'}),status:()=>({...state}),check:()=>{if(held)throw held;},drain:async()=>{},persist:async e=>events.push(e),diagnostics:()=>[{path:'/unrelated-stream',method:'GET'}],timeout:100,quiet:5,interval:1}};}
test('terminal scope settles original reads despite unrelated GET diagnostic; no networkidle call',async()=>{const f=fixture();await settleTerminalReads(f.options);assert.equal(f.events.at(-1).phase,'terminal-read-settlement-complete');assert.equal(f.events.at(-1).diagnostics[0].path,'/unrelated-stream');});
test('challenge and original pending response must finish before terminal success',async()=>{const f=fixture();f.state.pending=1;f.state.challenges=1;const done=settleTerminalReads(f.options);setTimeout(()=>{f.state.pending=0;f.state.challenges=0;f.state.epoch++;},10);await done;assert.equal(f.events.at(-1).state.epoch,2);});
for(const field of ['pending','challenges','busy'])test(`terminal refuses outstanding ${field}`,async()=>{const f=fixture();f.state[field]=1;await assert.rejects(settleTerminalReads({...f.options,timeout:15}),/timed out/);assert.equal(f.events.at(-1).phase,'terminal-read-settlement-held');});
test('late read resets quiet epoch and original uncertainty is not ignored',async()=>{const f=fixture();let drains=0;f.options.drain=async()=>{if(++drains===1){f.state.epoch++;f.hold(Error('Original response uncertain'));}};await assert.rejects(settleTerminalReads(f.options),/uncertain/);assert(!f.events.some(e=>e.phase==='terminal-read-settlement-complete'));});
test('drain itself stays bounded', async () => {
 const {options, events} = fixture();
 // Control only the quiet-period observations. The drain deadline uses
 // a real setTimeout and must reject the promise that never settles.
 let now = 0;
 const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
 const readStatus = options.status;
 let reads = 0;
 options.status = () => {
  if (reads++ > 0) now = options.quiet;
  return readStatus();
 };
 const drain = vi.fn(() => new Promise(() => {}));
 try {
  await assert.rejects(settleTerminalReads({...options, drain, timeout:15}), /drain timed out/);
  assert.equal(drain.mock.calls.length, 1);
  assert.equal(events.at(-1).phase, 'terminal-read-settlement-held');
 } finally {
  clock.mockRestore();
 }
});

test('diagnostics retain request-specific pending GET and failures without asserting an asset pass',async()=>{const{EventEmitter}=await import('node:events'),{observeRequestDiagnostics}=await import('./terminal-settlement.mjs');const page=new EventEmitter(),events=[],request={method:()=> 'GET',url:()=> 'http://127.0.0.1:4199/assets/example.js',resourceType:()=> 'script',failure:()=>({errorText:'failed'})};const observed=observeRequestDiagnostics(page,async e=>events.push(e));page.emit('request',request);assert.equal(observed.snapshot()[0].path,'/assets/example.js');page.emit('requestfailed',request);assert.equal(observed.snapshot().length,0);assert.equal(events.at(-1).phase,'browser-request-failed');observed.dispose();assert.equal(page.listenerCount('request'),0);});

test('terminal fence stops fresh refresh admissions before quiet wait, retaining already admitted reads',async()=>{const f=fixture();let closing=false,attempts=0;f.state.pending=1;const timer=setInterval(()=>{attempts++;if(!closing)f.state.epoch++;},1);f.options.fence=async()=>{closing=true;f.events.push({phase:'fenced'});};setTimeout(()=>{f.state.pending=0;},10);try{await settleTerminalReads({...f.options,quiet:10});assert(attempts>0);assert.equal(f.events[0].phase,'fenced');assert.equal(f.events.at(-1).phase,'terminal-read-settlement-complete');}finally{clearInterval(timer);}});
