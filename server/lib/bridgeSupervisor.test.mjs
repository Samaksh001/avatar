import * as Orchestrator from './orchestrator.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('bridgeSupervisor: start/stop lifecycle');
Orchestrator.startBridgeSupervisor(60_000);
Orchestrator.startBridgeSupervisor(60_000); 
check('starting twice does not throw', true);
Orchestrator.stopBridgeSupervisor();
Orchestrator.stopBridgeSupervisor(); 
check('stopping twice does not throw', true);

console.log('\nbridgeSupervisor: ensureBridge defaults to background mode (Session 0 safety)');
Orchestrator.ensureBridge().then((r) => {
  check('ensureBridge() runs without a mode argument and returns a real result', typeof r === 'object' && r !== null, r);
  console.log(`\nbridgeSupervisor: ${pass} passed, ${fails.length} failed`);
  if (fails.length) process.exit(1);
});
