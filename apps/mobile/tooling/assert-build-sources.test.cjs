const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {spawnSync}=require('node:child_process');
test('snapshot validation rejects deleted, renamed and untracked build inputs',{skip:process.platform!=='win32'},()=>{
  const root=mkdtempSync(join(tmpdir(),'account-book-manifest-'));
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const run=()=>spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-Command',
    `$ErrorActionPreference='Stop'; . ${quote(resolve(__dirname,'assert-build-sources.ps1'))}; Assert-BuildSources -Root ${quote(root)} -TrackedFiles @('apps/mobile/src/current.ts')`],{encoding:'utf8',windowsHide:true});
  try {
    mkdirSync(join(root,'apps/mobile/src'),{recursive:true});
    writeFileSync(join(root,'apps/mobile/src/current.ts'),'export {};');
    assert.equal(run().status,0);
    writeFileSync(join(root,'apps/mobile/src/deleted.ts'),'export {};');
    const rejected=run(); assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/Unmanaged build source/);
    rmSync(join(root,'apps/mobile/src/deleted.ts'));
    mkdirSync(join(root,'apps/mobile/node_modules/cache'),{recursive:true});
    writeFileSync(join(root,'apps/mobile/node_modules/cache/generated.js'),'generated');
    assert.equal(run().status,0);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
